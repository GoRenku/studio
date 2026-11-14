import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import { createDeterministicIdGenerator } from '../entity-ids.js';
import { createProjectDataService } from '../project-data-service.js';
import { writeConfig } from '../testing/project-data-fixtures.js';
import {
  STUDIO_COORDINATION_EVENT_VERSION,
  type StudioEvent,
  type StudioProjectRef,
} from './events.js';
import { STUDIO_EVENT_STORE_KEPT_EVENTS } from '../account-state/account-state-store.js';
import { resolveStudioEventStorePath } from '../account-state/local-studio-event-log.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { claimStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { createStudioCoordinationService } from './service.js';

/** Old activity from a tab long gone, enough to pass the compaction threshold. */
function oldActivity(count: number): string {
  const createdAt = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  return Array.from({ length: count }, (_, index) => JSON.stringify({
    id: `studio_event_old_${index}`,
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt,
    type: 'studio.browserSessionActive',
    browserSessionId: 'studio_browser_gone',
    activityKind: 'heartbeat',
    focus: { screen: 'projectLibrary' },
    source: { kind: 'studio', browserSessionId: 'studio_browser_gone' },
  } satisfies StudioEvent)).map((line) => `${line}\n`).join('');
}

describe('Studio event store compaction', () => {
  let homeDir: string;
  let storePath: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-event-compaction-'));
    storePath = resolveStudioEventStorePath({ homeDir });
    await fs.mkdir(path.dirname(storePath), { recursive: true });
  });

  it('leaves a store within its limit as it is', async () => {
    await fs.writeFile(storePath, oldActivity(STUDIO_EVENT_STORE_KEPT_EVENTS + 10));
    const before = await fs.readFile(storePath, 'utf8');

    await expect(currentCoreHost().account({ homeDir }).studioEvents.compact()).resolves.toEqual({
      compacted: false, keptEvents: STUDIO_EVENT_STORE_KEPT_EVENTS + 10, removedEvents: 0,
    });
    expect(await fs.readFile(storePath, 'utf8')).toBe(before);
    await expect(currentCoreHost().account({ homeDir: path.join(homeDir, 'no-store') }).studioEvents.compact()).resolves.toMatchObject({ compacted: false });
  });

  it('keeps the newest 2,000 events, and Studio current, waiting previews and old cursors stay right after the trim', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    const projectData = createProjectDataService();
    await projectData.createMovieProject({
      homeDir, projectName: 'harbor-film', title: 'Harbor Film', idGenerator: createDeterministicIdGenerator(),
    });
    const projectRef: StudioProjectRef = await projectData.resolveStudioProjectRef({ homeDir, projectName: 'harbor-film' });
    await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' });
    await fs.writeFile(storePath, oldActivity(3_000));
    const coordination = createStudioCoordinationService({ homeDir });
    const request = await coordination.requestGenerationPreviews({
      projectRef,
      previews: [{
        kind: 'mediaGenerationPreview', documentPath: 'tmp/a.json' as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
        prompt: 'Dawn', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
      }],
      source: { kind: 'cli', command: 'generation preview show' },
    });
    await coordination.appendStudioEvent({
      type: 'studio.focusChanged', projectRef, focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    });
    const currentBefore = await coordination.readStudioCurrent();
    const waitingBefore = await coordination.readWaitingGenerationPreviews(projectRef.id);
    const cursorBefore = (await coordination.readStudioEvents()).nextCursor;

    const compaction = await currentCoreHost().account({ homeDir }).studioEvents.compact();

    expect(compaction).toEqual({ compacted: true, keptEvents: STUDIO_EVENT_STORE_KEPT_EVENTS, removedEvents: 1_002 });
    const kept = (await coordination.readStudioEvents()).events;
    expect(kept).toHaveLength(STUDIO_EVENT_STORE_KEPT_EVENTS);
    expect(kept.slice(-2).map((event) => event.type)).toEqual(['studio.generationPreviewsRequested', 'studio.focusChanged']);
    expect(currentBefore).toMatchObject({ studio: { running: true, url: 'http://127.0.0.1:5173' }, project: { id: projectRef.id } });
    expect(await coordination.readStudioCurrent()).toEqual(currentBefore);
    expect(await coordination.readWaitingGenerationPreviews(projectRef.id)).toEqual(waitingBefore);
    expect(waitingBefore.requestEventIds).toEqual([request.event.id]);
    await expect(coordination.readStudioEvents({ after: cursorBefore })).resolves.toMatchObject({ events: [], resetCursor: true });
    expect((await fs.readdir(path.dirname(storePath))).filter((name) => name.endsWith('.writing'))).toEqual([]);
  });

  it('lets appends from this process wait for a running compaction', async () => {
    await fs.writeFile(storePath, oldActivity(3_000));
    const coordination = createStudioCoordinationService({ homeDir });

    const [compaction, appended] = await Promise.all([
      currentCoreHost().account({ homeDir }).studioEvents.compact(),
      coordination.appendStudioEvent({
        type: 'studio.browserSessionActive', browserSessionId: 'studio_browser_new',
        source: { kind: 'studio', browserSessionId: 'studio_browser_new' },
      }),
    ]);

    expect(compaction.compacted).toBe(true);
    const events = (await coordination.readStudioEvents()).events;
    expect(events).toHaveLength(STUDIO_EVENT_STORE_KEPT_EVENTS + 1);
    expect(events.at(-1)?.id).toBe(appended.id);
  });
});
