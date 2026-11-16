import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startFakeWorkosApi, type FakeWorkosApi } from '../../tests/fake-workos-api.mjs';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { resolveAccount } from './accounts.js';

const WORKOS_API_KEY = 'test-workos-api-key';
const WORKOS_ORGANIZATION_ID = 'org_test_renku_cloud';

let workos: FakeWorkosApi;
beforeAll(async () => {
  workos = await startFakeWorkosApi({ apiKey: WORKOS_API_KEY, organizationId: WORKOS_ORGANIZATION_ID });
});
afterAll(async () => {
  await workos.close();
});
afterEach(() => {
  workos.failWith(null);
  vi.useRealTimers();
});

function accountEnv(overrides: Partial<Record<string, string>> = {}) {
  const bucket = new MemoryBucket();
  const env = { WORKOS_API_ORIGIN: workos.origin, WORKOS_API_KEY, WORKOS_ORGANIZATION_ID, RENKU_BUCKET: bucket, ...overrides } as unknown as Env;
  return { env, bucket };
}

/** A person of their own per case, since accounts are remembered per WorkOS user for five minutes. */
function person(): { workosUserId: string; user: { id: string; email: string } } {
  const workosUserId = `user_${crypto.randomUUID()}`;
  return { workosUserId, user: { id: workosUserId, email: `${workosUserId}@example.test` } };
}

describe('resolveAccount membership', () => {
  it('creates the account of an active member of the Renku Cloud organization', async () => {
    const { env, bucket } = accountEnv();
    const ada = person();
    workos.setMembership(ada.workosUserId, 'active');

    const account = await resolveAccount(env, ada);

    expect(account).toMatchObject({ workosUserId: ada.workosUserId, email: ada.user.email });
    expect(bucket.objects.size).toBe(1);
  });

  it.each([
    ['no membership', undefined],
    ['an inactive membership', 'inactive'],
    ['a pending invitation', 'pending'],
  ] as const)('refuses a person with %s and writes no account record', async (_case, status) => {
    const { env, bucket } = accountEnv();
    const stranger = person();
    if (status) workos.setMembership(stranger.workosUserId, status);

    await expect(resolveAccount(env, stranger)).rejects.toMatchObject({ code: 'FRONT_DOOR_NOT_INVITED' });
    expect(bucket.objects.size).toBe(0);
  });

  it('refuses a member of another organization', async () => {
    const { env, bucket } = accountEnv({ WORKOS_ORGANIZATION_ID: 'org_test_other' });
    const member = person();
    workos.setMembership(member.workosUserId, 'active');

    await expect(resolveAccount(env, member)).rejects.toMatchObject({ code: 'FRONT_DOOR_NOT_INVITED' });
    expect(bucket.objects.size).toBe(0);
  });

  it.each([
    ['WorkOS fails', (): void => workos.failWith(500), {}],
    ['the API key is wrong', (): void => undefined, { WORKOS_API_KEY: 'wrong-key' }],
  ] as const)('fails closed when %s', async (_case, arrange, overrides) => {
    const { env, bucket } = accountEnv(overrides);
    const member = person();
    workos.setMembership(member.workosUserId, 'active');
    arrange();

    await expect(resolveAccount(env, member)).rejects.toMatchObject({ code: 'FRONT_DOOR_MEMBERSHIP_CHECK_FAILED' });
    expect(bucket.objects.size).toBe(0);
  });

  it('remembers membership for five minutes, then asks WorkOS again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { env } = accountEnv();
    const member = person();
    workos.setMembership(member.workosUserId, 'active');
    await resolveAccount(env, member);

    workos.setMembership(member.workosUserId, 'inactive');
    vi.setSystemTime(Date.now() + 4 * 60_000);
    await expect(resolveAccount(env, member)).resolves.toMatchObject({ workosUserId: member.workosUserId });

    vi.setSystemTime(Date.now() + 2 * 60_000);
    await expect(resolveAccount(env, member)).rejects.toMatchObject({ code: 'FRONT_DOOR_NOT_INVITED' });
  });
});
