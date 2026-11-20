import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { CallToolResult, ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import { CLOUD_MCP_URL } from './cloud-agent-authorization';

/** The names AI apps give themselves at initialize; Renku opens Codex panels only for the Codex one. */
export type CloudAgentClientName = 'codex-mcp-client' | 'claude-code';

/** What the Codex desktop app advertises at initialize, which lets Renku open its panels. */
const CODEX_APP_CAPABILITIES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };

/** A command batch waits 45 seconds before it answers with a run id. */
const AGENT_REQUEST_TIMEOUT_MS = 2 * 60_000;

/** One renku command for renku_command: its arguments and the text files it reads, at paths under tmp/. */
export interface RenkuCommand {
  args: string[];
  files?: Record<string, string>;
}

export interface RenkuCommandResult {
  index: number;
  args: string[];
  outcome: 'succeeded' | 'failed' | 'skipped';
  exitCode?: number;
  stdout?: string;
  stderr?: string;
}

/** renku_command's answer, as the tool contract names it. */
export type RenkuCommandReport =
  | { status: 'completed'; results: RenkuCommandResult[] }
  | { status: 'running'; runId: string; finished: number; total: number; runningCommand?: { index: number; stdout: string } };

/** One POST to the Worker's /mcp, as the AI app saw it. */
export interface McpExchange {
  methods: string[];
  status: number;
  /** The structured error code of a refused request, such as an unknown session's. */
  errorCode: string | null;
}

/** A file on the AI app's computer, sent with renku_upload. */
export interface AgentFile {
  fileName: string;
  bytes: Uint8Array;
  folder?: string;
}

/**
 * An AI app signed in to Renku Cloud as the suite's person, connected to the
 * Worker's /mcp over Streamable HTTP, as Codex or Claude Code connects.
 */
export class CloudAgent {
  readonly client: Client;
  /** Every POST this app sent to /mcp, in order. */
  readonly exchanges: McpExchange[];
  private readonly transport: StreamableHTTPClientTransport;
  private closed = false;

  constructor(client: Client, transport: StreamableHTTPClientTransport, exchanges: McpExchange[]) {
    this.client = client;
    this.transport = transport;
    this.exchanges = exchanges;
  }

  /** The MCP session the Worker gave this connection at initialize. */
  get sessionId(): string | undefined {
    return this.transport.sessionId;
  }

  lastExchange(method: string): McpExchange | undefined {
    return this.exchanges.findLast((exchange) => exchange.methods.includes(method));
  }

  /** Calls a tool and returns its structured answer; a tool error fails the case with that error. */
  async call<T>(tool: string, input: Record<string, unknown>): Promise<T> {
    const result = (await this.client.callTool({ name: tool, arguments: input }, undefined, { timeout: AGENT_REQUEST_TIMEOUT_MS })) as CallToolResult;
    if (result.isError) {
      throw new Error(`${tool} failed: ${JSON.stringify(result.structuredContent ?? result.content)}`);
    }
    return result.structuredContent as T;
  }

  async readResource(uri: string): Promise<ReadResourceResult> {
    return await this.client.readResource({ uri }, { timeout: AGENT_REQUEST_TIMEOUT_MS });
  }

  /** Runs one renku_command batch to the end, passing the run id back while it runs; every command must succeed. */
  async runCommands(commands: RenkuCommand[]): Promise<RenkuCommandResult[]> {
    let report = await this.call<RenkuCommandReport>('renku_command', { commands });
    while (report.status === 'running') {
      report = await this.call<RenkuCommandReport>('renku_command', { runId: report.runId });
    }
    const failed = report.results.filter((result) => result.outcome !== 'succeeded');
    if (failed.length > 0) {
      throw new Error(failed.map((result) => `renku ${result.args.join(' ')} ${result.outcome}: ${result.stderr ?? ''}`).join('\n'));
    }
    return report.results;
  }

  /** Runs one renku command with --json and reads its answer. */
  async renkuJson<T>(args: string[], files?: Record<string, string>): Promise<T> {
    const [result] = await this.runCommands([{ args: [...args, '--json'], ...(files ? { files } : {}) }]);
    return JSON.parse(result!.stdout ?? '') as T;
  }

  async openProject(projectName: string): Promise<void> {
    await this.runCommands([{ args: ['project', 'open', projectName, '--json'] }]);
  }

  /** Sends files from this computer in one renku_upload call and returns their project-relative paths; they arrive before the next command. */
  async uploadFiles(files: AgentFile[]): Promise<string[]> {
    const { uploads } = await this.call<{ uploads: { path: string; uploadUrl?: string }[] }>('renku_upload', {
      uploads: files.map((file) => ({ fileName: file.fileName, size: file.bytes.length, ...(file.folder ? { folder: file.folder } : {}) })),
    });
    for (const [index, file] of files.entries()) {
      const sent = await fetch(uploads[index]!.uploadUrl!, { method: 'PUT', body: new Uint8Array(file.bytes) });
      if (sent.status !== 201) {
        throw new Error(`Sending ${file.fileName} answered ${sent.status}: ${await sent.text()}`);
      }
    }
    return uploads.map((upload) => upload.path);
  }

  /** A project file's bytes through its renku_download link, as curl fetches it. */
  async downloadFile(projectRelativePath: string): Promise<Buffer> {
    const { files } = await this.call<{ files: { url: string }[] }>('renku_download', { paths: [projectRelativePath] });
    const response = await fetch(files[0]!.url);
    if (!response.ok) {
      throw new Error(`Downloading ${projectRelativePath} answered ${response.status}: ${await response.text()}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      await this.client.close();
    }
  }
}

/** An AI app connected to /mcp; with `pluginVersion`, every request carries it as a Renku Cloud plugin's connection file sends it. */
export async function connectCloudAgent(agentToken: string, clientName: CloudAgentClientName, pluginVersion?: string): Promise<CloudAgent> {
  const exchanges: McpExchange[] = [];
  const pluginHeader: Record<string, string> = pluginVersion === undefined ? {} : { 'Renku-Plugin-Version': pluginVersion };
  const transport = new StreamableHTTPClientTransport(CLOUD_MCP_URL, {
    requestInit: { headers: { Authorization: `Bearer ${agentToken}`, ...pluginHeader } },
    fetch: observingFetch(exchanges),
  });
  const client = new Client(
    { name: clientName, version: '1.0.0' },
    { capabilities: clientName === 'codex-mcp-client' ? (CODEX_APP_CAPABILITIES as never) : {} },
  );
  await client.connect(transport, { timeout: AGENT_REQUEST_TIMEOUT_MS });
  return new CloudAgent(client, transport, exchanges);
}

/**
 * The AI app's HTTP, recording each POST to /mcp. The Worker keeps no
 * standing GET stream and answers the SDK's GET with 405, the answer the MCP
 * spec gives for "no stream here".
 */
function observingFetch(exchanges: McpExchange[]): FetchLike {
  return async (url, init) => {
    const response = await fetch(url, init);
    if (String(url) === CLOUD_MCP_URL.href && (init?.method ?? 'GET') === 'POST') {
      exchanges.push({
        methods: jsonRpcMethods(init?.body),
        status: response.status,
        errorCode: response.ok ? null : await errorCode(response),
      });
    }
    return response;
  };
}

function jsonRpcMethods(body: unknown): string[] {
  if (typeof body !== 'string') {
    return [];
  }
  const parsed = JSON.parse(body) as unknown;
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((message) => {
    const method = (message as { method?: unknown } | null)?.method;
    return typeof method === 'string' ? [method] : [];
  });
}

async function errorCode(response: Response): Promise<string | null> {
  const body = (await response.clone().json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return typeof body?.error?.code === 'string' ? body.error.code : null;
}
