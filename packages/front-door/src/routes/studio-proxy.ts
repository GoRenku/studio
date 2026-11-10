import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { requireBrowserAccount } from './sign-in.js';

/**
 * Signed-in browser traffic to Studio. The front door enforces same-origin
 * here, then drops the Origin header: inside the sandbox Studio sees an
 * internal address, so its own origin check could never match the public one.
 */
export async function routeBrowserRequest(request: Request, env: Env): Promise<Response> {
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({
      code: 'FRONT_DOOR_ORIGIN_REJECTED',
      message: 'Studio requests must come from the Renku Studio page itself.',
    }));
  }
  const forwarded = new Request(request);
  forwarded.headers.delete('Origin');
  forwarded.headers.delete('Cookie');
  return await env.RENKU_SANDBOX.getByName(account.accountId).forward('studio', forwarded);
}
