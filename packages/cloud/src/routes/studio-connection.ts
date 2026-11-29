import { STUDIO_CONNECTION_CLOSE_CODES, type StudioConnectionCloseCode } from '@gorenku/studio-core/client';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { accountObjectOf } from '../objects/object-stubs.js';
import { forwardedRequest } from './object-forwarding.js';
import { checkBrowserAccount } from './sign-in.js';
import { studioOriginRejected } from './studio-api-errors.js';

/** What each membership refusal closes a Studio connection with. */
const REFUSAL_CLOSE_CODES: Readonly<Record<string, StudioConnectionCloseCode>> = {
  FRONT_DOOR_NOT_INVITED: STUDIO_CONNECTION_CLOSE_CODES.notMember,
  FRONT_DOOR_MEMBERSHIP_CHECK_FAILED: STUDIO_CONNECTION_CLOSE_CODES.tryAgainLater,
};

/**
 * A Studio tab's connection: the front door checks the upgrade, the page's
 * origin and the session, then hands the connection to the account's
 * AccountObject. A browser cannot read a refused upgrade, so a refusal Studio
 * must act on is an accepted connection closed at once with its code; the tab
 * makes no other request to learn why.
 */
export async function routeStudioConnection(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return errorResponse(426, new StructuredError({
      code: 'FRONT_DOOR_UPGRADE_REQUIRED',
      message: 'The Studio connection is a WebSocket.',
    }));
  }
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse(403, studioOriginRejected());
  }
  const check = await checkBrowserAccount(request, env);
  if (check.kind === 'signedOut') {
    return closedConnection(STUDIO_CONNECTION_CLOSE_CODES.signedOut, 'Sign in to Renku Cloud first.');
  }
  if (check.kind === 'refused') {
    return closedConnection(REFUSAL_CLOSE_CODES[check.error.code] ?? STUDIO_CONNECTION_CLOSE_CODES.tryAgainLater, check.error.code);
  }
  return await accountObjectOf(env, check.account.accountId).fetch(forwardedRequest(request));
}

function closedConnection(code: StudioConnectionCloseCode, reason: string): Response {
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}
