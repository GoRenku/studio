import { StructuredError } from '@gorenku/studio-diagnostics';

/** Spend limit: awake hours per account per UTC day. */
export const DAILY_AWAKE_HOURS_PER_ACCOUNT = 10;

/**
 * Per-account spend counters kept in the account's Durable Object storage,
 * so every request for that account sees one consistent total.
 */
export class StoredBytesCounter {
  private static readonly KEY = 'storedBytes';

  constructor(private readonly storage: DurableObjectStorage) {}

  /** Adds `bytes` unless that would pass `limit`; false means the quota is reached. */
  reserve(bytes: number, limit: number): boolean {
    const current = this.total();
    if (current + bytes > limit) {
      return false;
    }
    this.storage.kv.put(StoredBytesCounter.KEY, current + bytes);
    return true;
  }

  release(bytes: number): void {
    this.storage.kv.put(StoredBytesCounter.KEY, Math.max(0, this.total() - bytes));
  }

  total(): number {
    return this.storage.kv.get<number>(StoredBytesCounter.KEY) ?? 0;
  }
}

/** Awake time per UTC day, added up on every lifecycle tick while the container runs. */
export class DailyAwakeTime {
  private static readonly LAST_TICK = 'awakeLastTickAt';

  constructor(private readonly storage: DurableObjectStorage) {}

  /** Starts counting from now, for a container that just started. */
  begin(now: number): void {
    this.storage.kv.put(DailyAwakeTime.LAST_TICK, now);
  }

  tick(now: number): void {
    const last = this.storage.kv.get<number>(DailyAwakeTime.LAST_TICK) ?? now;
    const key = DailyAwakeTime.dayKey(now);
    this.storage.kv.put(key, (this.storage.kv.get<number>(key) ?? 0) + Math.max(0, now - last));
    this.storage.kv.put(DailyAwakeTime.LAST_TICK, now);
  }

  usedMs(now: number): number {
    return this.storage.kv.get<number>(DailyAwakeTime.dayKey(now)) ?? 0;
  }

  reached(now: number): boolean {
    return this.usedMs(now) >= DAILY_AWAKE_HOURS_PER_ACCOUNT * 3_600_000;
  }

  private static dayKey(now: number): string {
    return `awakeMs:${new Date(now).toISOString().slice(0, 10)}`;
  }
}

export function dailyHoursReachedError(): StructuredError {
  return new StructuredError({
    code: 'FRONT_DOOR_DAILY_HOURS_REACHED',
    message: `Your Renku sandbox has been awake for today's ${DAILY_AWAKE_HOURS_PER_ACCOUNT} hours.`,
    suggestion: 'Everything is saved. It can wake again after 00:00 UTC.',
  });
}

/** The operator's pause switch: no sandbox starts while CLOUD_PAUSED is "true". */
export function isCloudPaused(env: Env): boolean {
  // Typed from wrangler.jsonc's default; the deployed value is whatever the operator set.
  return String(env.CLOUD_PAUSED) === 'true';
}

export function cloudPausedError(env: Env): StructuredError | null {
  return isCloudPaused(env)
    ? new StructuredError({ code: 'FRONT_DOOR_CLOUD_PAUSED', message: 'Renku Cloud is paused for maintenance.', suggestion: 'Your work is saved. Try again later.' })
    : null;
}
