import { timingSafeEqual } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routeOperatorRequest } from './operator.js';

const OPERATOR_TOKEN = 'test-operator-token';

/** A sandbox namespace that records which accounts were put to sleep and answers as a sandbox with or without unsaved work would. */
function sandboxEnv(canSleep: boolean) {
  const slept: string[] = [];
  const env = {
    OPERATOR_TOKEN,
    RENKU_SANDBOX: {
      getByName: (accountId: string) => ({
        sleepNow: async () => {
          slept.push(accountId);
          return canSleep;
        },
      }),
    },
  } as unknown as Env;
  return { env, slept };
}

function sleepRequest(accountId: string, options: { method?: string; token?: string } = {}): Request {
  return new Request(`https://renku.example/operator/sandboxes/${accountId}/sleep`, {
    method: options.method ?? 'POST',
    headers: options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` },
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

describe('operator sandbox sleep', () => {
  it('puts the named account\'s sandbox to sleep after its final save', async () => {
    const { env, slept } = sandboxEnv(true);

    const response = await routeOperatorRequest(sleepRequest('acct-a', { token: OPERATOR_TOKEN }), env);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ asleep: true });
    expect(slept).toEqual(['acct-a']);
  });

  it('reports a sandbox that stays awake because it cannot save', async () => {
    const { env } = sandboxEnv(false);

    const response = await routeOperatorRequest(sleepRequest('acct-a', { token: OPERATOR_TOKEN }), env);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: 'FRONT_DOOR_SANDBOX_SLEEP_REFUSED' } });
  });

  it.each([
    ['no operator token', sleepRequest('acct-a')],
    ['a wrong operator token', sleepRequest('acct-a', { token: 'guess' })],
    ['a GET', sleepRequest('acct-a', { method: 'GET', token: OPERATOR_TOKEN })],
    ['an invalid account id', sleepRequest('acct_a!', { token: OPERATOR_TOKEN })],
  ])('does not exist for %s', async (_case, request) => {
    const { env, slept } = sandboxEnv(true);

    const response = await routeOperatorRequest(request, env);

    expect(response.status).toBe(404);
    expect(slept).toEqual([]);
  });
});
