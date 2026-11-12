import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { BusyState } from '../../../src/activity/busy-state.js';
import { CommandRuns } from '../../../src/agent-tools/command-runs.js';
import { createSandboxMcpServer } from '../../../src/processes/mcp-process.js';
import { createCloudPanelMediaDelivery } from '../../../src/processes/panel-media-links.js';
import { RENKU_TEST_CLI, renkuHomeEnvironment } from './local-renku.js';
import { startMemoryLinks, type MemoryLinks } from './memory-links.js';
import { startMemoryStorage, type MemoryStorage } from './memory-storage.js';

/** The names the AI apps Renku Cloud serves give themselves at initialize. */
export type AgentClientName = 'codex-mcp-client' | 'claude-code';

/** What the Codex desktop app advertises at initialize, which lets Renku open its panels. */
const CODEX_APP_CAPABILITIES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };

export interface CloudToolCall {
  tool: string;
  input: Record<string, unknown>;
}

export interface CloudToolError {
  code: string;
  message: string;
  suggestion?: string;
  issues?: unknown[];
}

/**
 * An AI app connected to Renku Cloud: the sandbox's real MCP server (the
 * panel tools plus the cloud agent tools) in this process, reached over an
 * in-memory MCP connection. Commands run the test renku program, and links
 * and storage are the in-memory front door.
 */
export interface CloudAgent {
  client: Client;
  links: MemoryLinks;
  storage: MemoryStorage;
  /** Every tool call this agent made, in order. */
  calls: readonly CloudToolCall[];
  /** Calls a tool and returns its structured answer; a tool error fails the scenario with the error. */
  call<T = Record<string, unknown>>(tool: string, input: Record<string, unknown>): Promise<T>;
  /** Calls a tool that is expected to fail and returns its structured error. */
  callForError(tool: string, input: Record<string, unknown>): Promise<CloudToolError>;
  close(): Promise<void>;
}

/**
 * Connects an agent for the person whose Renku home is `homeDir`. The sandbox
 * reads its home from this process's environment, as it does in the
 * container, so the environment is switched to that home until close.
 * `commandWaitMs` shortens how long renku_command waits before it answers
 * with a run id.
 */
export async function connectCloudAgent(options: { homeDir: string; clientName: AgentClientName; commandWaitMs?: number }): Promise<CloudAgent> {
  const restoreEnvironment = useEnvironment(renkuHomeEnvironment(options.homeDir));
  const storage = await startMemoryStorage();
  const links = await startMemoryLinks({ storage });
  const server = createSandboxMcpServer({
    panelMediaDelivery: createCloudPanelMediaDelivery(links.client, links.origin),
    agentTools: { runs: new CommandRuns(RENKU_TEST_CLI, new BusyState(), { waitMs: options.commandWaitMs }), links: links.client, storage: storage.client },
  });
  const client = new Client(
    { name: options.clientName, version: '1.0.0' },
    { capabilities: options.clientName === 'codex-mcp-client' ? (CODEX_APP_CAPABILITIES as never) : {} },
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const calls: CloudToolCall[] = [];
  const callTool = async (tool: string, input: Record<string, unknown>): Promise<CallToolResult> => {
    calls.push({ tool, input: structuredClone(input) });
    return (await client.callTool({ name: tool, arguments: input })) as CallToolResult;
  };
  return {
    client, links, storage, calls,
    async call<T>(tool: string, input: Record<string, unknown>): Promise<T> {
      const result = await callTool(tool, input);
      if (result.isError) {
        throw new Error(`${tool} failed: ${JSON.stringify(result.structuredContent)}`);
      }
      return result.structuredContent as T;
    },
    async callForError(tool, input) {
      const result = await callTool(tool, input);
      if (!result.isError) {
        throw new Error(`${tool} unexpectedly succeeded: ${JSON.stringify(result.structuredContent)}`);
      }
      return (result.structuredContent as { error: CloudToolError }).error;
    },
    async close() {
      await client.close();
      await server.close();
      await links.close();
      await storage.close();
      restoreEnvironment();
    },
  };
}

function useEnvironment(values: Record<string, string>): () => void {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}
