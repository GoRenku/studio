/** Studio marks its own polling and heartbeat responses so an open, idle tab does not keep a sandbox awake. */
export const ACTIVITY_HEADER = 'X-Renku-Activity';

export const IDLE_BEFORE_SLEEP_MS = 15 * 60_000;

export function isBackgroundResponse(response: Response): boolean {
  return response.headers.get(ACTIVITY_HEADER) === 'background';
}

/** When the person or their agent last did something in the sandbox, kept in the Durable Object. */
export class ActivityLog {
  private static readonly KEY = 'lastActivityAt';

  constructor(private readonly storage: DurableObjectStorage) {}

  record(now: number): void {
    this.storage.kv.put(ActivityLog.KEY, now);
  }

  idleFor(now: number): number {
    return now - (this.storage.kv.get<number>(ActivityLog.KEY) ?? now);
  }
}
