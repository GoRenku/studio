/**
 * Per-account spend counters kept in the account's Durable Object storage,
 * so every request for that account sees one consistent total.
 */
export class StoredBytesCounter {
  private static readonly KEY = 'storedBytes';

  constructor(private readonly storage: DurableObjectStorage) {}

  /** Adds `bytes` unless that would pass `limit`; false means the quota is reached. */
  reserve(bytes: number, limit: number): boolean {
    const current = this.storage.kv.get<number>(StoredBytesCounter.KEY) ?? 0;
    if (current + bytes > limit) {
      return false;
    }
    this.storage.kv.put(StoredBytesCounter.KEY, current + bytes);
    return true;
  }

  release(bytes: number): void {
    const current = this.storage.kv.get<number>(StoredBytesCounter.KEY) ?? 0;
    this.storage.kv.put(StoredBytesCounter.KEY, Math.max(0, current - bytes));
  }

  total(): number {
    return this.storage.kv.get<number>(StoredBytesCounter.KEY) ?? 0;
  }
}
