import { isStructuredError } from '@gorenku/studio-diagnostics';
import { resolveAccount } from '../accounts/accounts.js';
import { verifyAgentToken } from '../accounts/agent-tokens.js';
import { errorResponse } from '../http/error-response.js';
import type { ForwardPolicy } from '../sandbox-object/renku-sandbox.js';
import { agentSignInChallenge, mcpResource } from './oauth-metadata.js';

/** The MCP method an open panel polls with every few seconds. */
const PANEL_POLL_METHODS: ReadonlySet<string> = new Set(['resources/read']);

/** Agent traffic: an AuthKit token for this /mcp resource, from an invited person, reaches that person's sandbox. */
export async function routeAgentRequest(request: Request, env: Env): Promise<Response> {
  let accountId: string;
  try {
    const identity = await verifyAgentToken(env, request, mcpResource(request));
    accountId = (await resolveAccount(env, identity)).accountId;
  } catch (error) {
    if (!isStructuredError(error)) {
      throw error;
    }
    return error.code === 'FRONT_DOOR_NOT_INVITED' ? errorResponse(403, error) : agentSignInChallenge(request, error);
  }
  return await env.RENKU_SANDBOX.getByName(accountId).forward('mcp', request, await mcpForwardPolicy(request));
}

/**
 * Only the agent at work wakes the sandbox: a POST carrying anything other
 * than panel polls, including a body that is not JSON. A request whose
 * JSON-RPC messages are all panel polls reaches the sandbox only while it is
 * awake, so a panel left open gets 503 from a sleeping sandbox instead of
 * waking it. So does the client's standing GET stream, which MCP clients
 * reopen on their own after a sleep, and a DELETE ending a session. The body
 * is read from a clone, so the request is forwarded unchanged.
 */
export async function mcpForwardPolicy(request: Request): Promise<ForwardPolicy> {
  if (request.method !== 'POST') {
    return 'only-if-awake';
  }
  let body: unknown;
  try {
    body = JSON.parse(await request.clone().text());
  } catch {
    return 'wake';
  }
  const messages = Array.isArray(body) ? body : [body];
  return messages.length > 0 && messages.every(isPanelPoll) ? 'only-if-awake' : 'wake';
}

function isPanelPoll(message: unknown): boolean {
  const method = (message as { method?: unknown } | null)?.method;
  return typeof method === 'string' && PANEL_POLL_METHODS.has(method);
}
