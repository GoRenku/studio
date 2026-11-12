import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { InitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createCodexServer, type PanelMediaDelivery } from '@gorenku/studio-codex';
import { createCodexServerOptions } from '@gorenku/studio-cli/runtime-composition';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import { registerCloudAgentTools, type CloudAgentToolDependencies } from '../agent-tools/register-cloud-agent-tools.js';
import { listen, readJsonBody, writeJsonError } from './http-listener.js';
import { ACTIVITY_HEADER, BACKGROUND_ACTIVITY, isBackgroundMcpRequest } from './mcp-activity.js';
import { findInitializeRequest, resolveSavedMcpSessionsFolder, SavedMcpSessions } from './mcp-sessions.js';

/** The MCP web connection's port inside the container; the front door forwards signed-in agent traffic here. */
export const MCP_PORT = 5180;
const MCP_PATH = '/mcp';
const SESSION_HEADER = 'mcp-session-id';

/**
 * Today's Renku MCP server over Streamable HTTP. Each agent connection gets its
 * own server so the client identity read at initialize stays per connection.
 */
export interface McpProcessOptions {
  panelMediaDelivery: PanelMediaDelivery;
  agentTools: CloudAgentToolDependencies;
}

interface McpConnections {
  options: McpProcessOptions;
  saved: SavedMcpSessions;
  live: Map<string, StreamableHTTPServerTransport>;
}

export async function startMcpProcess(options: McpProcessOptions): Promise<Server> {
  const saved = new SavedMcpSessions(resolveSavedMcpSessionsFolder());
  await saved.removeExpired();
  return await listen(createServer(createMcpRequestListener(options, saved)), MCP_PORT);
}

/**
 * Serves /mcp with live sessions in memory. A session the memory does not
 * know, for example after the sandbox slept, is rebuilt from its saved record.
 */
export function createMcpRequestListener(options: McpProcessOptions, saved: SavedMcpSessions): RequestListener {
  const connections: McpConnections = { options, saved, live: new Map() };
  return (request, response) => {
    void handleMcpRequest(connections, request, response).catch((error: unknown) => {
      writeJsonError(response, 500, isStructuredError(error) ? error.code : 'SANDBOX_MCP_REQUEST_FAILED', error instanceof Error ? error.message : String(error));
    });
  };
}

async function handleMcpRequest(connections: McpConnections, request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (new URL(request.url ?? '/', 'http://sandbox.local').pathname !== MCP_PATH) {
    writeJsonError(response, 404, 'SANDBOX_MCP_NOT_FOUND', `The MCP connection is served at ${MCP_PATH}.`);
    return;
  }
  const body = request.method === 'POST' ? await readJsonBody(request) : { json: undefined };
  if (!body) {
    writeJsonError(response, 400, 'SANDBOX_MCP_REQUEST_INVALID', 'The MCP request body is not valid JSON.');
    return;
  }
  if (isBackgroundMcpRequest(request.method, body.json)) {
    response.setHeader(ACTIVITY_HEADER, BACKGROUND_ACTIVITY);
  }
  const sessionId = request.headers[SESSION_HEADER];
  if (typeof sessionId !== 'string') {
    await openSession(connections, randomUUID(), findInitializeRequest(body.json)).handleRequest(request, response, body.json);
    return;
  }
  const transport = connections.live.get(sessionId) ?? (await connections.saved.rebuild(sessionId, (id) => openSession(connections, id)));
  if (!transport) {
    // The spec tells clients to start a new session when theirs is unknown, for example after it expired.
    writeJsonError(response, 404, 'SANDBOX_MCP_SESSION_NOT_FOUND', 'This MCP session is not known to the sandbox. Start a new session.');
    return;
  }
  await transport.handleRequest(request, response, body.json);
}

/** A transport and server for one session id; a new session's initialize request is saved once the transport accepts it. */
function openSession(connections: McpConnections, sessionId: string, initialize?: InitializeRequest): StreamableHTTPServerTransport {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => sessionId,
    onsessioninitialized: async (id) => {
      connections.live.set(id, transport);
      if (initialize) {
        await connections.saved.save(id, initialize);
      }
    },
    onsessionclosed: async (id) => {
      connections.live.delete(id);
      await connections.saved.forget(id);
    },
  });
  transport.onclose = () => {
    if (transport.sessionId) {
      connections.live.delete(transport.sessionId);
    }
  };
  void createSandboxMcpServer(connections.options).connect(transport);
  return transport;
}

/** One agent connection's MCP server: today's Renku panel tools plus the cloud agent tools. */
export function createSandboxMcpServer(options: McpProcessOptions): McpServer {
  const server = createCodexServer(createCodexServerOptions({ panelMediaDelivery: options.panelMediaDelivery }));
  registerCloudAgentTools(server, options.agentTools);
  return server;
}
