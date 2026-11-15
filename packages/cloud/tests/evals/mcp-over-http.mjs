// MCP over Streamable HTTP for the eval launcher: the address the agent's AI
// app knows Renku Cloud by, which records its traffic on the way to the
// Worker, and the fake provider's own server.
import { request as httpRequest } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { readBody, sendError, startLoopbackServer } from './loopback-http.mjs';

/**
 * Stands where the AI app's Renku Cloud address points, in front of the
 * Worker's /mcp: every request is forwarded with the eval person's agent
 * token, as an AI app signed in to Renku Cloud sends it, and its answer
 * streamed back. Each initialize and tool call in a request body is
 * recorded on the way: `traffic` holds `clients` (the name each client gave
 * itself at initialize, such as `claude-code` or `codex-mcp-client`) and
 * `calls` (`{ tool, input, at }`, in order). The Worker itself is unchanged.
 */
export async function startRecordingMcpFront({ workerOrigin, agentToken }) {
  const traffic = { clients: [], calls: [] };
  const worker = new URL(workerOrigin);
  const server = await startLoopbackServer(async (request, response, url) => {
    if (url.pathname !== '/mcp') {
      sendError(response, 404, 'CLOUD_EVAL_MCP_ROUTE_UNKNOWN', 'Renku Cloud\'s MCP server is at /mcp.');
      return;
    }
    const body = await readBody(request);
    recordMessages(traffic, body);
    const headers = { ...request.headers, host: worker.host, authorization: `Bearer ${(await agentToken()).token}` };
    const upstream = httpRequest(new URL(`${url.pathname}${url.search}`, worker), { method: request.method, headers }, (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(response);
    });
    response.on('close', () => upstream.destroy());
    upstream.on('error', (error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendError(response, 502, 'CLOUD_EVAL_MCP_FRONT_FAILED', error.message);
    });
    upstream.end(body);
  });
  return { ...server, traffic };
}

function recordMessages(traffic, body) {
  if (body.length === 0) {
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    return;
  }
  for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
    const { method, params } = message ?? {};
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
export async function startStatelessMcpServer(createServer) {
  return await startLoopbackServer(async (request, response, url) => {
    if (url.pathname !== '/mcp' || request.method !== 'POST') {
      sendError(response, 405, 'CLOUD_EVAL_MCP_METHOD_NOT_ALLOWED', 'This MCP server takes POST /mcp only, without sessions.');
      return;
    }
    const body = JSON.parse((await readBody(request)).toString('utf8'));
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
