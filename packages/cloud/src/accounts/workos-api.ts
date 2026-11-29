import { StructuredError } from '@gorenku/studio-diagnostics';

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
  const url = new URL('/user_management/authorize', env.WORKOS_API_ORIGIN);
  url.search = new URLSearchParams({ client_id: env.WORKOS_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', provider: 'authkit', state }).toString();
  return url.toString();
}

export function workosLogoutUrl(env: Env, sessionId: string, returnTo: string): string {
  const url = new URL('/user_management/sessions/logout', env.WORKOS_API_ORIGIN);
  url.search = new URLSearchParams({ session_id: sessionId, return_to: returnTo }).toString();
  return url.toString();
}

export async function authenticateWithCode(env: Env, code: string): Promise<WorkosAuthentication> {
  const response = await fetch(new URL('/user_management/authenticate', env.WORKOS_API_ORIGIN), {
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
  const response = await fetch(new URL(`/user_management/users/${encodeURIComponent(userId)}`, env.WORKOS_API_ORIGIN), {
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

/**
 * Whether WorkOS lists an active membership of this user in the Renku Cloud organization
 * (WORKOS_ORGANIZATION_ID). Any failure to get an answer is FRONT_DOOR_MEMBERSHIP_CHECK_FAILED,
 * never a guess either way.
 */
export async function fetchActiveMembership(env: Env, workosUserId: string): Promise<boolean> {
  const url = new URL('/user_management/organization_memberships', env.WORKOS_API_ORIGIN);
  url.search = new URLSearchParams({ user_id: workosUserId, organization_id: env.WORKOS_ORGANIZATION_ID }).toString();
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${env.WORKOS_API_KEY}` } });
  } catch {
    throw membershipCheckFailed('WorkOS could not be reached');
  }
  if (!response.ok) {
    throw membershipCheckFailed(`HTTP ${response.status}`);
  }
  const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
  if (!Array.isArray(body?.data)) {
    throw membershipCheckFailed('WorkOS answered without a membership list');
  }
  return body.data.some((membership: { organization_id?: unknown; status?: unknown }) => membership.organization_id === env.WORKOS_ORGANIZATION_ID && membership.status === 'active');
}

function membershipCheckFailed(reason: string): StructuredError {
  return new StructuredError({
    code: 'FRONT_DOOR_MEMBERSHIP_CHECK_FAILED',
    message: `Renku Cloud could not check your membership with WorkOS (${reason}).`,
    suggestion: 'Try again in a minute.',
  });
}
