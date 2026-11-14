import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { resolveAccount } from '../accounts/accounts.js';
import { createSessionCookie } from '../accounts/browser-sessions.js';
import { listAllObjects } from '../files/bucket-listing.js';
import { errorResponse } from '../http/error-response.js';

type OperatorRoute = (request: Request, env: Env) => Promise<Response>;

/** Each operator route by method and path. */
const OPERATOR_ROUTES: Readonly<Record<string, OperatorRoute>> = {
  'GET /operator/accounts': findAccountByEmail,
  'POST /operator/browser-sessions': createBrowserSession,
};

function notFound(): Response {
  return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
}

/**
 * Operator-only access: finding an account by email, and a browser session
 * for an invited person without WorkOS, which the local end-to-end check
 * signs in with. Requires the OPERATOR_TOKEN secret; without it these routes
 * do not exist.
 */
export async function routeOperatorRequest(request: Request, env: Env): Promise<Response> {
  if (!env.OPERATOR_TOKEN || !(await sameSecret(request.headers.get('Authorization') ?? '', `Bearer ${env.OPERATOR_TOKEN}`))) {
    return notFound();
  }
  const route = OPERATOR_ROUTES[`${request.method} ${new URL(request.url).pathname}`];
  return route ? await route(request, env) : notFound();
}

/** Accounts exist once their person has signed in. */
async function findAccountByEmail(request: Request, env: Env): Promise<Response> {
  const email = new URL(request.url).searchParams.get('email') ?? '';
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix: 'directory/users/' });
  for (const object of objects) {
    const record = (await (await env.RENKU_BUCKET.get(object.key))?.json()) as { accountId: string; email: string } | undefined;
    if (record && record.email.toLowerCase() === email.trim().toLowerCase()) {
      return Response.json({ accountId: record.accountId, email: record.email });
    }
  }
  return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_ACCOUNT_UNKNOWN', message: `No account for ${email}.`, suggestion: 'The person signs in to Renku Cloud once first.' }));
}

/**
 * POST /operator/browser-sessions with `{ workosUserId, email }`: signs an
 * invited person in as if they had come back from AuthKit, creating their
 * account on first use, and answers with the session cookie.
 */
async function createBrowserSession(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { workosUserId?: unknown; email?: unknown } | null;
  if (typeof body?.workosUserId !== 'string' || body.workosUserId === '' || typeof body.email !== 'string' || body.email === '') {
    return errorResponse(400, new StructuredError({
      code: 'FRONT_DOOR_OPERATOR_REQUEST_INVALID',
      message: 'A browser session needs a workosUserId and an email.',
      suggestion: 'Send JSON with workosUserId and email strings.',
    }));
  }
  try {
    const account = await resolveAccount(env, { workosUserId: body.workosUserId, user: { id: body.workosUserId, email: body.email } });
    const secure = new URL(request.url).protocol === 'https:';
    return Response.json({ accountId: account.accountId }, { headers: { 'Set-Cookie': await createSessionCookie(env, { account }, secure) } });
  } catch (error) {
    if (isStructuredError(error)) return errorResponse(error.code === 'FRONT_DOOR_NOT_INVITED' ? 403 : 400, error);
    throw error;
  }
}

async function sameSecret(actual: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([crypto.subtle.digest('SHA-256', encoder.encode(actual)), crypto.subtle.digest('SHA-256', encoder.encode(expected))]);
  return crypto.subtle.timingSafeEqual(left, right);
}
