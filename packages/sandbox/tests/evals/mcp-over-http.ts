import { request as httpRequest } from 'node:http';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { readBody, sendError, startLoopbackServer, type LoopbackServer } from '../scenarios/harness/loopback-server.js';

/** One MCP tool call an AI app made, in order, with the time it arrived. */
export interface RecordedToolCall {
  tool: string;
  input: Record<string, unknown>;
  at: string;
}

/** What an MCP connection's clients said and asked for. */
export interface McpTraffic {
  /** The name each client gave itself at initialize, such as `claude-code` or `codex-mcp-client`. */
  clients: string[];
  calls: RecordedToolCall[];
}

export interface RecordingMcpProxy extends LoopbackServer {
  traffic: McpTraffic;
}

/**
 * Stands in front of an MCP server as the front door stands in front of the
 * sandbox: every request is forwarded unchanged and its answer streamed back,
 * and each initialize and tool call in a request body is recorded on the way.
 */
export async function startRecordingMcpProxy(target: string): Promise<RecordingMcpProxy> {
  const traffic: McpTraffic = { clients: [], calls: [] };
  const server = await startLoopbackServer(async (request, response, url) => {
    const body = await readBody(request);
    recordMessages(traffic, body);
    const upstream = httpRequest(`${target}${url.pathname}${url.search}`, { method: request.method, headers: request.headers }, (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(response);
    });
    response.on('close', () => upstream.destroy());
    upstream.on('error', (error) => {
      if (response.headersSent) {
        response.destroy();
      } else {
        sendError(response, 502, 'EVAL_MCP_PROXY_FAILED', error.message);
      }
    });
    upstream.end(body);
  });
  return { ...server, traffic };
}

function recordMessages(traffic: McpTraffic, body: Buffer): void {
  if (body.length === 0) {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    return;
  }
  for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
    const { method, params } = (message ?? {}) as { method?: string; params?: { name?: string; arguments?: Record<string, unknown>; clientInfo?: { name?: string } } };
    if (method === 'initialize' && params?.clientInfo?.name) {
      traffic.clients.push(params.clientInfo.name);
    }
    if (method === 'tools/call' && params?.name) {
      traffic.calls.push({ tool: params.name, input: params.arguments ?? {}, at: new Date().toISOString() });
    }
  }
}

/**
 * Serves MCP over Streamable HTTP without sessions: each POST to `/mcp` gets
 * a new server from `createServer`, which shares its state with the others.
 */
export async function startStatelessMcpServer(createServer: () => McpServer): Promise<LoopbackServer> {
  return await startLoopbackServer(async (request, response, url) => {
    if (url.pathname !== '/mcp' || request.method !== 'POST') {
      sendError(response, 405, 'EVAL_MCP_METHOD_NOT_ALLOWED', 'This MCP server takes POST /mcp only, without sessions.');
      return;
    }
    const body = JSON.parse((await readBody(request)).toString('utf8')) as unknown;
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  });
}
