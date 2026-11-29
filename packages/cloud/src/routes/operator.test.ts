import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFakeWorkosApi, type FakeWorkosApi } from '../../tests/fake-workos-api.mjs';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { routeOperatorRequest } from './operator.js';

const OPERATOR_TOKEN = 'test-operator-token';

const INVITED = 'person@example.test';
const WORKOS_API_KEY = 'test-workos-api-key';
const WORKOS_ORGANIZATION_ID = 'org_test_renku_cloud';

let workos: FakeWorkosApi;
beforeAll(async () => {
  workos = await startFakeWorkosApi({ apiKey: WORKOS_API_KEY, organizationId: WORKOS_ORGANIZATION_ID, members: ['user_1'] });
});
afterAll(async () => {
  await workos.close();
});

/** An operator environment over an in-memory bucket, with user_1 a member of the Renku Cloud organization. */
function operatorEnv() {
  const bucket = new MemoryBucket();
  const env = {
    OPERATOR_TOKEN,
    SESSION_SIGNING_KEY: 'test-session-signing-key',
    WORKOS_API_ORIGIN: workos.origin,
    WORKOS_API_KEY,
    WORKOS_ORGANIZATION_ID,
    RENKU_BUCKET: bucket,
  } as unknown as Env;
  return { env, bucket };
}

function sessionRequest(body: unknown, token: string | null = OPERATOR_TOKEN, method = 'POST'): Request {
  return new Request('https://renku.example/operator/browser-sessions', {
    method,
    headers: { 'Content-Type': 'application/json', ...(token === null ? {} : { Authorization: `Bearer ${token}` }) },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
}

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

  it('refuses a person who is not a member, and a request without the fields', async () => {
    const { env, bucket } = operatorEnv();
    const refused = await routeOperatorRequest(sessionRequest({ workosUserId: 'user_2', email: 'stranger@example.test' }), env);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: 'FRONT_DOOR_NOT_INVITED' } });
    expect(bucket.objects.size).toBe(0);
    const invalid = await routeOperatorRequest(sessionRequest({ email: INVITED }), env);
    expect(invalid.status).toBe(400);
  });

  it('answers 503 when WorkOS cannot answer the membership check', async () => {
    const { env, bucket } = operatorEnv();
    workos.setMembership('user_3', 'active');
    workos.failWith(500);
    try {
      const response = await routeOperatorRequest(sessionRequest({ workosUserId: 'user_3', email: 'member@example.test' }), env);
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: { code: 'FRONT_DOOR_MEMBERSHIP_CHECK_FAILED' } });
      expect(bucket.objects.size).toBe(0);
    } finally {
      workos.failWith(null);
    }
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
