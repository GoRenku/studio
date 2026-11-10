import { isStructuredError } from '@gorenku/studio-diagnostics';
import { resolveAccount } from '../accounts/accounts.js';
import { verifyAgentToken } from '../accounts/agent-tokens.js';
import { errorResponse } from '../http/error-response.js';
import { agentSignInChallenge, mcpResource } from './oauth-metadata.js';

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
  return await env.RENKU_SANDBOX.getByName(accountId).forward('mcp', request, 'wake');
}
