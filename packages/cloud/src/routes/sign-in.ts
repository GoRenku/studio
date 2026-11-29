import { decodeJwt } from 'jose';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { resolveAccount, type RenkuAccount } from '../accounts/accounts.js';
import { clearSessionCookie, cookie, createSessionCookie, readBrowserSession, readCookie } from '../accounts/browser-sessions.js';
import { MEMBERSHIP_REFUSAL_STATUS } from '../accounts/memberships.js';
import { authenticateWithCode, workosAuthorizeUrl, workosLogoutUrl } from '../accounts/workos-api.js';
import { errorResponse } from '../http/error-response.js';
import { escapeHtml, renderPage } from '../pages/page-shell.js';

const STATE_COOKIE = 'renku_sign_in_state';

function isSecure(request: Request): boolean {
  return new URL(request.url).protocol === 'https:';
}

/** Sends the browser to AuthKit, remembering a one-time state value to check on return. */
export async function startSignIn(request: Request, env: Env): Promise<Response> {
  const state = crypto.randomUUID();
  const redirectUri = `${new URL(request.url).origin}/cloud/sign-in/callback`;
  return new Response(null, {
    status: 302,
    headers: { Location: workosAuthorizeUrl(env, redirectUri, state), 'Set-Cookie': cookie(STATE_COOKIE, state, 600, isSecure(request)) },
  });
}

export async function finishSignIn(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== readCookie(request, STATE_COOKIE)) {
    return signInProblem(new StructuredError({ code: 'FRONT_DOOR_SIGN_IN_STATE_INVALID', message: 'This sign-in link is not valid any more.', suggestion: 'Start signing in again.' }));
  }
  try {
    const authentication = await authenticateWithCode(env, code);
    const account = await resolveAccount(env, { workosUserId: authentication.user.id, user: authentication.user });
    const sid = decodeJwt(authentication.accessToken).sid;
    const headers = new Headers({ Location: '/' });
    headers.append('Set-Cookie', await createSessionCookie(env, { account, workosSessionId: typeof sid === 'string' ? sid : undefined }, isSecure(request)));
    headers.append('Set-Cookie', cookie(STATE_COOKIE, '', 0, isSecure(request)));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    if (isStructuredError(error)) {
      return signInProblem(error);
    }
    throw error;
  }
}

export async function signOut(request: Request, env: Env): Promise<Response> {
  const session = await readBrowserSession(env, request);
  const origin = new URL(request.url).origin;
  const location = session?.workosSessionId ? workosLogoutUrl(env, session.workosSessionId, `${origin}/`) : `${origin}/`;
  return new Response(null, { status: 302, headers: { Location: location, 'Set-Cookie': clearSessionCookie(isSecure(request)) } });
}

/** Who sent browser traffic: a signed-in account, no valid session, or a person the membership check refused or could not check. */
export type BrowserAccountCheck =
  | { kind: 'account'; account: RenkuAccount }
  | { kind: 'signedOut' }
  | { kind: 'refused'; error: StructuredError };

export async function checkBrowserAccount(request: Request, env: Env): Promise<BrowserAccountCheck> {
  const session = await readBrowserSession(env, request);
  if (!session) {
    return { kind: 'signedOut' };
  }
  try {
    const account = await resolveAccount(env, { workosUserId: session.account.workosUserId, user: { id: session.account.workosUserId, email: session.account.email } });
    return { kind: 'account', account };
  } catch (error) {
    if (isStructuredError(error)) {
      return { kind: 'refused', error };
    }
    throw error;
  }
}

/** The signed-in account for browser traffic, or the response that asks the person to sign in. */
export async function requireBrowserAccount(request: Request, env: Env): Promise<RenkuAccount | Response> {
  const check = await checkBrowserAccount(request, env);
  if (check.kind === 'signedOut') {
    return signInRequired(request);
  }
  return check.kind === 'refused' ? signInProblem(check.error) : check.account;
}

function signInRequired(request: Request): Response {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname.startsWith('/studio-api/')) {
    return errorResponse(401, new StructuredError({ code: 'FRONT_DOOR_SIGN_IN_REQUIRED', message: 'Sign in to Renku Cloud first.', suggestion: 'Reload the page to sign in.' }));
  }
  return new Response(null, { status: 302, headers: { Location: '/cloud/sign-in' } });
}

function signInProblem(error: StructuredError): Response {
  return renderPage({
    title: 'Sign-in problem',
    status: MEMBERSHIP_REFUSAL_STATUS[error.code] ?? 400,
    body: `<h1>Renku Cloud sign-in</h1><p>${escapeHtml(error.message)}</p>${error.suggestion ? `<p>${escapeHtml(error.suggestion)}</p>` : ''}<p><a href="/cloud/sign-out">Sign out</a> · <a href="/cloud/sign-in">Sign in again</a></p>`,
  });
}
