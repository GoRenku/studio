import type { Context } from 'hono';

/**
 * Marks a response as background traffic (event polling, heartbeats), so a
 * host that sleeps Studio when nobody uses it does not count an idle open tab.
 */
export const STUDIO_ACTIVITY_HEADER = 'X-Renku-Activity';

export function markBackgroundActivity(c: Context): void {
  c.header(STUDIO_ACTIVITY_HEADER, 'background');
}
