import { STUDIO_CONNECTION_PATH } from '@gorenku/studio-core/client';
import { errorResponse } from '../http/error-response.js';
import { forwardStudioApiRequest } from './object-forwarding.js';
import { routeStudioConnection } from './studio-connection.js';
import { requireBrowserAccount } from './sign-in.js';
import { studioOriginRejected } from './studio-api-errors.js';

/**
 * `/studio-api/*`: signed-in Studio traffic, which the account's objects
 * answer. The front door enforces same-origin before any object sees the
 * request.
 */
export async function routeStudioApiRequest(request: Request, env: Env): Promise<Response> {
  if (new URL(request.url).pathname === STUDIO_CONNECTION_PATH) {
    return await routeStudioConnection(request, env);
  }
  const account = await requireBrowserAccount(request, env);
  if (account instanceof Response) {
    return account;
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return errorResponse(403, studioOriginRejected());
  }
  return await forwardStudioApiRequest({ request, env, account });
}
