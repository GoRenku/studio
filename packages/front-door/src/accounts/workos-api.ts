import { StructuredError } from '@gorenku/studio-diagnostics';

const WORKOS_API = 'https://api.workos.com';

export interface WorkosUser {
  id: string;
  email: string;
}

export interface WorkosAuthentication {
  user: WorkosUser;
  accessToken: string;
}

/** AuthKit's hosted sign-in page for this front door. */
export function workosAuthorizeUrl(env: Env, redirectUri: string, state: string): string {
  const url = new URL('/user_management/authorize', WORKOS_API);
  url.search = new URLSearchParams({ client_id: env.WORKOS_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', provider: 'authkit', state }).toString();
  return url.toString();
}

export function workosLogoutUrl(sessionId: string, returnTo: string): string {
  const url = new URL('/user_management/sessions/logout', WORKOS_API);
  url.search = new URLSearchParams({ session_id: sessionId, return_to: returnTo }).toString();
  return url.toString();
}

export async function authenticateWithCode(env: Env, code: string): Promise<WorkosAuthentication> {
  const response = await fetch(new URL('/user_management/authenticate', WORKOS_API), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.WORKOS_CLIENT_ID, client_secret: env.WORKOS_API_KEY, grant_type: 'authorization_code', code }),
  });
  if (!response.ok) {
    throw new StructuredError({
      code: 'FRONT_DOOR_SIGN_IN_FAILED',
      message: `WorkOS refused the sign-in code (HTTP ${response.status}).`,
      suggestion: 'Start signing in again.',
    });
  }
  const body = (await response.json()) as { user: WorkosUser; access_token: string };
  return { user: { id: body.user.id, email: body.user.email }, accessToken: body.access_token };
}

export async function fetchWorkosUser(env: Env, userId: string): Promise<WorkosUser> {
  const response = await fetch(new URL(`/user_management/users/${encodeURIComponent(userId)}`, WORKOS_API), {
    headers: { Authorization: `Bearer ${env.WORKOS_API_KEY}` },
  });
  if (!response.ok) {
    throw new StructuredError({
      code: 'FRONT_DOOR_ACCOUNT_UNKNOWN',
      message: `WorkOS has no user for this sign-in (HTTP ${response.status}).`,
      suggestion: 'Sign in again from your AI app.',
    });
  }
  const body = (await response.json()) as WorkosUser;
  return { id: body.id, email: body.email };
}
