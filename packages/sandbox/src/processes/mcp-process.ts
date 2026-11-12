import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createCodexServer, type PanelMediaDelivery } from '@gorenku/studio-codex';
import { createCodexServerOptions } from '@gorenku/studio-cli/runtime-composition';
import { registerCloudAgentTools, type CloudAgentToolDependencies } from '../agent-tools/register-cloud-agent-tools.js';
import { listen, writeJsonError } from './http-listener.js';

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

export async function startMcpProcess(options: McpProcessOptions): Promise<Server> {
  const sessions = new Map<string, StreamableHTTPServerTransport>();
  const server = createServer((request, response) => {
    void handleMcpRequest(sessions, options, request, response).catch((error: unknown) => {
      writeJsonError(response, 500, 'SANDBOX_MCP_REQUEST_FAILED', error instanceof Error ? error.message : String(error));
    });
  });
  return await listen(server, MCP_PORT);
}

async function handleMcpRequest(sessions: Map<string, StreamableHTTPServerTransport>, options: McpProcessOptions, request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (new URL(request.url ?? '/', 'http://sandbox.local').pathname !== MCP_PATH) {
    writeJsonError(response, 404, 'SANDBOX_MCP_NOT_FOUND', `The MCP connection is served at ${MCP_PATH}.`);
    return;
  }
  const sessionId = request.headers[SESSION_HEADER];
  if (typeof sessionId === 'string') {
    const transport = sessions.get(sessionId);
    if (!transport) {
      // The spec tells clients to start a new session when theirs is unknown, for example after the sandbox slept.
      writeJsonError(response, 404, 'SANDBOX_MCP_SESSION_NOT_FOUND', 'This MCP session is not known to the sandbox. Start a new session.');
      return;
    }
    await transport.handleRequest(request, response);
    return;
  }
  await openSession(sessions, options).handleRequest(request, response);
}

function openSession(sessions: Map<string, StreamableHTTPServerTransport>, options: McpProcessOptions): StreamableHTTPServerTransport {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (id) => {
      sessions.set(id, transport);
    },
    onsessionclosed: (id) => {
      sessions.delete(id);
    },
  });
  transport.onclose = () => {
    if (transport.sessionId) {
      sessions.delete(transport.sessionId);
    }
  };
  void createSandboxMcpServer(options).connect(transport);
  return transport;
}

/** One agent connection's MCP server: today's Renku panel tools plus the cloud agent tools. */
export function createSandboxMcpServer(options: McpProcessOptions): McpServer {
  const server = createCodexServer(createCodexServerOptions({ panelMediaDelivery: options.panelMediaDelivery }));
  registerCloudAgentTools(server, options.agentTools);
  return server;
}
