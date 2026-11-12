import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStudioCoordinationService } from '@gorenku/studio-core/server';
import { createStudioEventsRoute } from './studio-events.js';

describe('Studio event polling', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-events-route-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  it('G5: answers a cursor from before a restart with the event store end and resetCursor', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    await coordination.appendStudioEvent({
      type: 'studio.browserSessionActive',
      browserSessionId: 'studio_browser_one',
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    });
    const route = createStudioEventsRoute({ coordination, projectData: {} as never, token: { value: 'token' } });
    const current = (await (await route.request('/')).json()) as { nextCursor: string; resetCursor: boolean };
    expect(current.resetCursor).toBe(false);

    const stale = await route.request(`/?after=${Number(current.nextCursor) + 1_000}`);

    expect(stale.status).toBe(200);
    expect(await stale.json()).toEqual({ events: [], nextCursor: current.nextCursor, warnings: [], resetCursor: true });
  });
});
