import { ErrorCode, isJSONRPCRequest, type JSONRPCRequest, type JSONRPCResponse } from '@modelcontextprotocol/sdk/types.js';
import type { AccountObject } from '../account-object/account-object.js';
import { agentFailure } from '../commands/command-failure.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import type { PanelCatalog } from './panel-catalog.js';

/**
 * Where the front door answers one MCP message of a session:
 * - `agentTools`: its own server (the renku_* tools, initialize, ping);
 * - `toolList`: its own server, with the panel tools added to the answer;
 * - `panelCatalog`: the panel resource listings, from the catalog;
 * - `panelServer`: a panel tool call or resource read, forwarded to a Project's object.
 */
export type McpMessageDestination =
  | { kind: 'agentTools' }
  | { kind: 'toolList' }
  | { kind: 'panelCatalog'; request: JSONRPCRequest }
  | { kind: 'panelServer'; request: JSONRPCRequest; namedProject: string | null };

const CATALOG_METHODS = new Set(['resources/list', 'resources/templates/list']);

/** The Project a panel tool call names: Renku's panel openings take it as their `project` argument. */
function namedProjectOf(request: JSONRPCRequest): string | null {
  const project = (request.params as { arguments?: { project?: unknown } } | undefined)?.arguments?.project;
  return typeof project === 'string' ? project : null;
}

/**
 * Reads where a request body goes. Panel routing takes one request per HTTP
 * request, as MCP's current protocol sends them; anything else, batches
 * included, is the front door's own server's.
 */
export function mcpMessageDestination(body: unknown, catalog: PanelCatalog): McpMessageDestination {
  if (!isJSONRPCRequest(body)) return { kind: 'agentTools' };
  if (body.method === 'tools/list') return { kind: 'toolList' };
  if (CATALOG_METHODS.has(body.method)) return { kind: 'panelCatalog', request: body };
  if (body.method === 'resources/read') return { kind: 'panelServer', request: body, namedProject: null };
  const toolName = (body.params as { name?: unknown } | undefined)?.name;
  if (body.method === 'tools/call' && typeof toolName === 'string' && catalog.toolNames.has(toolName)) {
    return { kind: 'panelServer', request: body, namedProject: namedProjectOf(body) };
  }
  return { kind: 'agentTools' };
}

/** The catalog's answer to a panel resource listing; the catalog is short, so there is no next page. */
export function answerFromCatalog(request: JSONRPCRequest, catalog: PanelCatalog): JSONRPCResponse {
  const result = request.method === 'resources/list' ? { resources: catalog.resources } : { resourceTemplates: catalog.resourceTemplates };
  return { jsonrpc: '2.0', id: request.id, result };
}

/** A tools/list answer of the front door's own server, with the panel tools after its own. */
export function withPanelTools(answer: JSONRPCResponse, catalog: PanelCatalog): JSONRPCResponse {
  if (!('result' in answer)) return answer;
  const own = (answer.result as { tools?: unknown[] }).tools ?? [];
  return { ...answer, result: { ...answer.result, tools: [...own, ...catalog.tools] } };
}

/** A failure before the panel server answered, as the panels report theirs: a tool error for a tool call, an MCP error for a resource read. */
function panelFailure(request: JSONRPCRequest, error: unknown): JSONRPCResponse {
  const failure = agentFailure(error);
  const text = JSON.stringify({ error: failure });
  if (request.method === 'tools/call') {
    return { jsonrpc: '2.0', id: request.id, result: { isError: true, content: [{ type: 'text', text }], structuredContent: { error: failure } } };
  }
  return { jsonrpc: '2.0', id: request.id, error: { code: ErrorCode.InternalError, message: text, data: { error: failure } } };
}

/**
 * Forwards a panel request to the ProjectObject the account names for it,
 * with the session's saved initialize; null when the session is not known.
 * The account's routing and the Project's own failures come back as the
 * request's answer, so the agent reads them as it reads a panel's.
 */
export async function forwardPanelRequest(input: {
  env: Env;
  account: DurableObjectStub<AccountObject>;
  accountId: string;
  sessionId: string;
  destination: Extract<McpMessageDestination, { kind: 'panelServer' }>;
}): Promise<JSONRPCResponse | null> {
  const { request } = input.destination;
  try {
    // The stub's type of this answer loses the initialize's open records; RPC copies it unchanged.
    const route = await unwrapRpc((input.account as unknown as Pick<AccountObject, 'routePanelMessage'>).routePanelMessage(input.sessionId, input.destination.namedProject));
    if (!route) return null;
    const project = projectObjectOf(input.env, { accountId: input.accountId, projectId: route.project.projectId });
    return await unwrapRpc(project.answerPanelRequest(route.initialize, request)) as JSONRPCResponse;
  } catch (error) {
    return panelFailure(request, error);
  }
}
