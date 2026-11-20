import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isInitializeRequest, SUPPORTED_PROTOCOL_VERSIONS, type InitializeRequest, type JSONRPCResponse } from '@modelcontextprotocol/sdk/types.js';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { McpSessionInitialize } from '../account-object/mcp-sessions.js';
import { resolveAccount } from '../accounts/accounts.js';
import { verifyAgentToken } from '../accounts/agent-tokens.js';
import { MEMBERSHIP_REFUSAL_STATUS } from '../accounts/memberships.js';
import { createAgentToolServer } from '../agent-tools/agent-tool-server.js';
import { pluginReleases, pluginSessionLogRecord, readPluginSession } from '../agent-tools/plugin-release.js';
import { errorResponse } from '../http/error-response.js';
import { accountObjectOf } from '../objects/object-stubs.js';
import { panelCatalog, type PanelCatalog } from '../panels/panel-catalog.js';
import { answerFromCatalog, forwardPanelRequest, mcpMessageDestination, withPanelTools } from '../panels/panel-messages.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { agentSignInChallenge, mcpResource } from './oauth-metadata.js';

const SESSION_HEADER = 'mcp-session-id';
/** Session ids are the UUIDs this front door hands out; anything else is unknown. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The account that a signed-in agent's request works for, or the response that asks it to sign in. */
async function agentAccountId(request: Request, env: Env): Promise<string | Response> {
  try {
    const identity = await verifyAgentToken(env, request, mcpResource(request));
    return (await resolveAccount(env, identity)).accountId;
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    const refusal = MEMBERSHIP_REFUSAL_STATUS[error.code];
    return refusal === undefined ? agentSignInChallenge(request, error) : errorResponse(refusal, error);
  }
}

function mcpError(status: number, code: string, message: string): Response {
  return errorResponse(status, new StructuredError({ code, message }));
}

async function readBody(request: Request): Promise<{ json: unknown } | null> {
  if (request.method !== 'POST') return { json: undefined };
  try {
    return { json: await request.json() };
  } catch {
    return null;
  }
}

function sessionNotFound(): Response {
  // The spec tells clients to start a new session when theirs is unknown, for example after it expired.
  return mcpError(404, 'CLOUD_MCP_SESSION_NOT_FOUND', 'This MCP session is not known to Renku Cloud. Start a new session.');
}

/**
 * The transport's protocol version check, for the panel messages the front
 * door answers or forwards itself: a version the SDK does not support is
 * refused as the transport refuses it; no header means the default version.
 */
function unsupportedProtocolVersion(request: Request): Response | null {
  const version = request.headers.get('mcp-protocol-version');
  if (version === null || SUPPORTED_PROTOCOL_VERSIONS.includes(version)) return null;
  const message = `Bad Request: Unsupported protocol version: ${version} (supported versions: ${SUPPORTED_PROTOCOL_VERSIONS.join(', ')})`;
  return Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, { status: 400 });
}

/** An answer the front door gives itself, as its transport gives JSON answers. */
function jsonRpcAnswer(answer: JSONRPCResponse, sessionId: string): Response {
  return Response.json(answer, { headers: { [SESSION_HEADER]: sessionId } });
}

/** The transport's tools/list answer with the panel tools added. */
async function withPanelToolsAnswer(response: Response, catalog: PanelCatalog): Promise<Response> {
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return response;
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  return new Response(JSON.stringify(withPanelTools(await response.json() as JSONRPCResponse, catalog)), { status: response.status, headers });
}

function findInitializeRequest(body: unknown): InitializeRequest | undefined {
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  return messages.find(isInitializeRequest);
}

/** Sends one saved message through the transport, as an exchange whose answer nobody reads. */
async function replay(transport: WebStandardStreamableHTTPServerTransport, request: Request, message: Record<string, unknown>, sessionId?: string): Promise<void> {
  const headers = new Headers({ Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' });
  if (sessionId) headers.set(SESSION_HEADER, sessionId);
  const response = await transport.handleRequest(new Request(request.url, { method: 'POST', headers, body: JSON.stringify(message) }), { parsedBody: message });
  await response.body?.cancel();
  if (!response.ok) {
    throw new StructuredError({
      code: 'CLOUD_MCP_SESSION_REBUILD_FAILED',
      message: `The saved MCP session could not be rebuilt: ${String(message.method)} answered ${response.status}.`,
      suggestion: 'Start a new MCP session from the AI app.',
    });
  }
}

/**
 * `/mcp`: the agent tools over MCP's Streamable HTTP transport, for a signed-in,
 * invited person's AI app. Every request gets a new server and transport in
 * this Worker; a session's initialize is saved with the account, and each
 * later request in the session replays it first, so the server knows the
 * client (and so the AI app its commands run for) whichever isolate serves
 * the request. Answers are JSON; there is no standing GET stream, since the
 * tools send nothing on their own.
 *
 * The Codex panels are listed with the agent tools, from a catalog of the
 * panel server every ProjectObject runs; their tool calls and resource reads
 * are forwarded to the object of the Project the account names for the
 * session, which answers them with the session's own initialize. The front
 * door only routes these messages; it has no panel logic.
 *
 * Each request's server is told the session's plugin (the version header and
 * the client name; see agent-tools/plugin-release.ts), and a new session
 * writes one log line naming them.
 */
export async function routeAgentRequest(request: Request, env: Env): Promise<Response> {
  const accountId = await agentAccountId(request, env);
  if (accountId instanceof Response) return accountId;
  if (request.method === 'GET') {
    return new Response(null, { status: 405, headers: { Allow: 'POST, DELETE' } });
  }
  const body = await readBody(request);
  if (!body) return mcpError(400, 'CLOUD_MCP_REQUEST_INVALID', 'The MCP request body is not valid JSON.');
  const account = accountObjectOf(env, accountId);
  const sessionId = request.headers.get(SESSION_HEADER);
  if (sessionId === null) {
    const initialize = findInitializeRequest(body.json);
    const session = readPluginSession(request, initialize?.params.clientInfo.name, await pluginReleases(BUNDLED_PRODUCT_FILES));
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: async (id) => {
        if (!initialize) return;
        await unwrapRpc(account.saveMcpSession(id, initialize.params as McpSessionInitialize));
        console.log(JSON.stringify(pluginSessionLogRecord(session)));
      },
    });
    await createAgentToolServer(env, accountId, session).connect(transport);
    return await transport.handleRequest(request, { parsedBody: body.json });
  }
  if (!SESSION_ID.test(sessionId)) return sessionNotFound();
  const catalog = await panelCatalog();
  const destination = mcpMessageDestination(body.json, catalog);
  const refusedVersion = destination.kind === 'panelServer' || destination.kind === 'panelCatalog' ? unsupportedProtocolVersion(request) : null;
  if (refusedVersion) return refusedVersion;
  if (destination.kind === 'panelServer') {
    const answer = await forwardPanelRequest({ env, account, accountId, sessionId, destination });
    return answer ? jsonRpcAnswer(answer, sessionId) : sessionNotFound();
  }
  const saved = await unwrapRpc(account.readMcpSession(sessionId));
  if (!saved) return sessionNotFound();
  if (destination.kind === 'panelCatalog') return jsonRpcAnswer(answerFromCatalog(destination.request, catalog), sessionId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => sessionId,
    enableJsonResponse: true,
    onsessionclosed: async (id) => await unwrapRpc(account.forgetMcpSession(id)),
  });
  const session = readPluginSession(request, (saved as McpSessionInitialize).clientInfo.name, await pluginReleases(BUNDLED_PRODUCT_FILES));
  await createAgentToolServer(env, accountId, session).connect(transport);
  await replay(transport, request, { jsonrpc: '2.0', id: `renku-session-rebuild-${sessionId}`, method: 'initialize', params: saved });
  await replay(transport, request, { jsonrpc: '2.0', method: 'notifications/initialized' }, sessionId);
  const response = await transport.handleRequest(request, { parsedBody: body.json });
  return destination.kind === 'toolList' ? await withPanelToolsAnswer(response, catalog) : response;
}
