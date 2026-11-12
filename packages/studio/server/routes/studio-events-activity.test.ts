import { describe, expect, it, vi } from 'vitest';
import type { StudioCoordinationService } from '@gorenku/studio-core/server';
import { createStudioEventsRoute } from './studio-events.js';

function eventsRoute() {
  const coordination = {
    readStudioEvents: vi.fn(async () => ({ events: [], nextCursor: '0', warnings: [], resetCursor: false })),
    appendStudioEvent: vi.fn(async (event: object) => ({ id: '1', ...event })),
  } as unknown as StudioCoordinationService;
  return createStudioEventsRoute({ coordination, projectData: {} as never, token: { value: 'token' } });
}

describe('Studio activity marking', () => {
  it('marks the event poll as background traffic', async () => {
    const response = await eventsRoute().request('/?after=0');
    expect(response.headers.get('X-Renku-Activity')).toBe('background');
  });

  it.each([
    ['heartbeat', 'background'],
    ['focused', null],
    ['visible', null],
  ])('marks a %s browser session report as %s', async (activityKind, expected) => {
    const response = await eventsRoute().request('/browser-sessions/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Renku-Studio-Token': 'token' },
      body: JSON.stringify({ browserSessionId: 'browser-1', activityKind }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Renku-Activity')).toBe(expected);
  });
});
