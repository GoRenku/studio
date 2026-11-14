import { timingSafeEqual } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { routeOperatorRequest } from './operator.js';

const OPERATOR_TOKEN = 'test-operator-token';

const INVITED = 'person@example.test';

/** An operator environment over an in-memory bucket. */
function operatorEnv() {
  const bucket = new MemoryBucket();
  const env = { OPERATOR_TOKEN, SESSION_SIGNING_KEY: 'test-session-signing-key', INVITED_EMAILS: INVITED, RENKU_BUCKET: bucket } as unknown as Env;
  return { env, bucket };
}

function sessionRequest(body: unknown, token: string | null = OPERATOR_TOKEN, method = 'POST'): Request {
  return new Request('https://renku.example/operator/browser-sessions', {
    method,
    headers: { 'Content-Type': 'application/json', ...(token === null ? {} : { Authorization: `Bearer ${token}` }) },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
}

// The Workers runtime provides crypto.subtle.timingSafeEqual; Node does not.
beforeAll(() => {
  Object.defineProperty(crypto.subtle, 'timingSafeEqual', {
    configurable: true,
    value: (left: ArrayBuffer, right: ArrayBuffer) => timingSafeEqual(Buffer.from(left), Buffer.from(right)),
  });
});

afterAll(() => {
  Reflect.deleteProperty(crypto.subtle, 'timingSafeEqual');
});

describe('operator browser sessions', () => {
  it('signs an invited person in, creating their account once, and finds the account by email', async () => {
    const { env } = operatorEnv();

    const first = await routeOperatorRequest(sessionRequest({ workosUserId: 'user_1', email: INVITED }), env);
    const second = await routeOperatorRequest(sessionRequest({ workosUserId: 'user_1', email: INVITED }), env);

    expect(first.status).toBe(200);
    const { accountId } = (await first.json()) as { accountId: string };
    expect(await second.json()).toEqual({ accountId });
    expect(first.headers.get('Set-Cookie')).toMatch(/^renku_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/);
    const found = await routeOperatorRequest(new Request(`https://renku.example/operator/accounts?email=${INVITED}`, { headers: { Authorization: `Bearer ${OPERATOR_TOKEN}` } }), env);
    expect(await found.json()).toEqual({ accountId, email: INVITED });
  });

  it('refuses a person who is not invited, and a request without the fields', async () => {
    const { env } = operatorEnv();
    const refused = await routeOperatorRequest(sessionRequest({ workosUserId: 'user_2', email: 'stranger@example.test' }), env);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: 'FRONT_DOOR_NOT_INVITED' } });
    const invalid = await routeOperatorRequest(sessionRequest({ email: INVITED }), env);
    expect(invalid.status).toBe(400);
  });

  it.each([
    ['no operator token', sessionRequest({ workosUserId: 'user_1', email: INVITED }, null)],
    ['a wrong operator token', sessionRequest({ workosUserId: 'user_1', email: INVITED }, 'guess')],
    ['a GET', sessionRequest(null, OPERATOR_TOKEN, 'GET')],
  ])('does not exist for %s', async (_case, request) => {
    const { env, bucket } = operatorEnv();

    const response = await routeOperatorRequest(request, env);

    expect(response.status).toBe(404);
    expect(bucket.objects.size).toBe(0);
  });
});
