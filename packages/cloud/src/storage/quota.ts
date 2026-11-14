import type { AccountScope } from './bucket-layout.js';
import { StorageApiError } from './storage-errors.js';

/** Spend limit: stored bytes per account across saves, stored files, temporary files and settings. */
export const STORAGE_QUOTA_BYTES_PER_ACCOUNT = 50 * 1024 ** 3;

/**
 * Reserves room before a write. The account's Durable Object keeps the
 * running total, so concurrent writes from one account see one counter.
 */
export async function reserveStorage(env: Env, scope: AccountScope, bytes: number): Promise<void> {
  const accepted = await env.RENKU_SANDBOX.getByName(scope.accountId).reserveStoredBytes(bytes, STORAGE_QUOTA_BYTES_PER_ACCOUNT);
  if (!accepted) {
    throw new StorageApiError(
      507,
      'FRONT_DOOR_STORAGE_QUOTA_REACHED',
      `This account has reached its ${STORAGE_QUOTA_BYTES_PER_ACCOUNT / 1024 ** 3} GB storage limit.`,
      'Delete projects or temporary files you no longer need; old saves are pruned automatically.'
    );
  }
}

/** Gives back room after a write turned out unnecessary or an object was deleted. */
export async function releaseStorage(env: Env, scope: AccountScope, bytes: number): Promise<void> {
  if (bytes > 0) {
    await env.RENKU_SANDBOX.getByName(scope.accountId).releaseStoredBytes(bytes);
  }
}

export function requireContentLength(request: Request): number {
  const length = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new StorageApiError(411, 'FRONT_DOOR_STORAGE_LENGTH_REQUIRED', 'Uploads must send Content-Length.');
  }
  return length;
}
