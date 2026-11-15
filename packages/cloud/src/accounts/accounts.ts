import { assertInvited } from './invites.js';
import { fetchWorkosUser, type WorkosUser } from './workos-api.js';

/** A Renku Cloud account, owned by one WorkOS user: its AccountObject is named by the account id, and its Projects' blobs live under `accounts/<accountId>/`. */
export interface RenkuAccount {
  accountId: string;
  workosUserId: string;
  email: string;
}

interface AccountRecord {
  accountId: string;
  email: string;
  createdAt: string;
}

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { account: RenkuAccount; until: number }>();

function directoryKey(workosUserId: string): string {
  return `directory/users/${workosUserId}.json`;
}

/**
 * Finds or creates the account for a WorkOS user. The invite list is checked
 * every time, so removing an email revokes access.
 */
export async function resolveAccount(env: Env, identity: { workosUserId: string; user?: WorkosUser }): Promise<RenkuAccount> {
  const cached = cache.get(identity.workosUserId);
  if (cached && cached.until > Date.now()) {
    assertInvited(env, cached.account.email);
    return cached.account;
  }
  const account = (await readAccount(env, identity.workosUserId)) ?? (await createAccount(env, identity.user ?? (await fetchWorkosUser(env, identity.workosUserId))));
  assertInvited(env, account.email);
  cache.set(identity.workosUserId, { account, until: Date.now() + CACHE_MS });
  return account;
}

async function readAccount(env: Env, workosUserId: string): Promise<RenkuAccount | undefined> {
  const object = await env.RENKU_BUCKET.get(directoryKey(workosUserId));
  if (!object) {
    return undefined;
  }
  const record = (await object.json()) as AccountRecord;
  return { accountId: record.accountId, workosUserId, email: record.email };
}

async function createAccount(env: Env, user: WorkosUser): Promise<RenkuAccount> {
  // Only invited people get an account record at all.
  assertInvited(env, user.email);
  const record: AccountRecord = { accountId: crypto.randomUUID(), email: user.email, createdAt: new Date().toISOString() };
  const written = await env.RENKU_BUCKET.put(directoryKey(user.id), JSON.stringify(record), {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
  });
  if (!written) {
    // Another request created it first; use theirs.
    const existing = await readAccount(env, user.id);
    if (existing) {
      return existing;
    }
  }
  return { accountId: record.accountId, workosUserId: user.id, email: user.email };
}
