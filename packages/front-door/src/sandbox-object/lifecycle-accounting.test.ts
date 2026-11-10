import { describe, expect, it } from 'vitest';
import { memoryDurableStorage } from '../testing/memory-durable-storage.js';
import { ActivityLog, IDLE_BEFORE_SLEEP_MS, isBackgroundResponse } from './activity.js';
import { DailyAwakeTime, StoredBytesCounter, cloudPausedError } from './spend-limits.js';

describe('activity accounting', () => {
  it('ignores responses Studio marks as background', () => {
    expect(isBackgroundResponse(new Response(null, { headers: { 'X-Renku-Activity': 'background' } }))).toBe(true);
    expect(isBackgroundResponse(new Response(null))).toBe(false);
  });

  it('measures idle time from the last counted activity', () => {
    const log = new ActivityLog(memoryDurableStorage());
    log.record(1_000);
    expect(log.idleFor(1_000 + IDLE_BEFORE_SLEEP_MS)).toBe(IDLE_BEFORE_SLEEP_MS);
  });
});

describe('spend limits', () => {
  it('counts awake time per UTC day and stops at ten hours', () => {
    const awake = new DailyAwakeTime(memoryDurableStorage());
    const start = Date.UTC(2026, 10, 10, 8, 0, 0);
    awake.begin(start);
    awake.tick(start + 9 * 3_600_000);
    expect(awake.reached(start + 9 * 3_600_000)).toBe(false);
    awake.tick(start + 10 * 3_600_000);
    expect(awake.reached(start + 10 * 3_600_000)).toBe(true);
    expect(awake.reached(Date.UTC(2026, 10, 11, 0, 0, 1))).toBe(false);
  });

  it('refuses storage reservations past the quota', () => {
    const counter = new StoredBytesCounter(memoryDurableStorage());
    expect(counter.reserve(8, 10)).toBe(true);
    expect(counter.reserve(5, 10)).toBe(false);
    counter.release(8);
    expect(counter.total()).toBe(0);
  });

  it('reports the pause switch', () => {
    expect(cloudPausedError({ CLOUD_PAUSED: 'true' } as unknown as Env)?.code).toBe('FRONT_DOOR_CLOUD_PAUSED');
    expect(cloudPausedError({ CLOUD_PAUSED: 'false' } as unknown as Env)).toBeNull();
  });
});
