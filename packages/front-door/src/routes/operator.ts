import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { listAllObjects } from '../storage/bucket-listing.js';
import { handleStorageRequest } from '../storage/storage-api.js';

const SANDBOX_SLEEP_PATH = /^\/operator\/sandboxes\/(?<accountId>[A-Za-z0-9-]{1,64})\/sleep$/;

/**
 * Operator-only access for the import script and the end-to-end suite: the
 * storage API for a named account, finding an account by email, and putting
 * an account's sandbox to sleep now. Requires the OPERATOR_TOKEN secret;
 * without it these routes do not exist.
 */
export async function routeOperatorRequest(request: Request, env: Env): Promise<Response> {
  if (!env.OPERATOR_TOKEN || !(await sameSecret(request.headers.get('Authorization') ?? '', `Bearer ${env.OPERATOR_TOKEN}`))) {
    return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
  }
  const url = new URL(request.url);
  if (url.pathname === '/operator/accounts') {
    return await findAccountByEmail(env, url.searchParams.get('email') ?? '');
  }
  const sleep = SANDBOX_SLEEP_PATH.exec(url.pathname);
  if (sleep?.groups && request.method === 'POST') {
    return await sleepSandbox(env, sleep.groups.accountId!);
  }
  const match = /^\/operator\/storage\/(?<accountId>[A-Za-z0-9-]{1,64})(?<path>\/.*)$/.exec(url.pathname);
  if (!match?.groups) {
    return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
  }
  const internal = new URL(`http://storage.renku.internal${match.groups.path}${url.search}`);
  return await handleStorageRequest(env, { accountId: match.groups.accountId! }, new Request(internal, request));
}

/** Accounts exist once their person has signed in; the operator imports into an existing account. */
async function findAccountByEmail(env: Env, email: string): Promise<Response> {
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix: 'directory/users/' });
  for (const object of objects) {
    const record = (await (await env.RENKU_BUCKET.get(object.key))?.json()) as { accountId: string; email: string } | undefined;
    if (record && record.email.toLowerCase() === email.trim().toLowerCase()) {
      return Response.json({ accountId: record.accountId, email: record.email });
    }
  }
  return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_ACCOUNT_UNKNOWN', message: `No account for ${email}.`, suggestion: 'The person signs in to Renku Cloud once; then import.' }));
}

/** POST /operator/sandboxes/<accountId>/sleep: the same final save and stop as an idle sandbox gets. */
async function sleepSandbox(env: Env, accountId: string): Promise<Response> {
  if (!(await env.RENKU_SANDBOX.getByName(accountId).sleepNow())) {
    return errorResponse(409, new StructuredError({
      code: 'FRONT_DOOR_SANDBOX_SLEEP_REFUSED',
      message: 'The sandbox has changes it cannot save right now, so it stays awake.',
      suggestion: 'Try again once its saves succeed; the status page names the save problem.',
    }));
  }
  return Response.json({ asleep: true });
}

async function sameSecret(actual: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([crypto.subtle.digest('SHA-256', encoder.encode(actual)), crypto.subtle.digest('SHA-256', encoder.encode(expected))]);
  return crypto.subtle.timingSafeEqual(left, right);
}
