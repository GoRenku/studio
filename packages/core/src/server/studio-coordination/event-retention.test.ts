import { describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import { STUDIO_EVENT_STORE_KEPT_EVENTS } from '../account-state/account-state-store.js';
import { hasLiveBrowserSessionOnProject } from './browser-session-activity.js';
import { findLiveMovieStudioFocus } from './current-projection.js';
import { selectRetainedStudioEvents } from './event-retention.js';
import {
  STUDIO_COORDINATION_EVENT_VERSION,
  type StudioBrowserSessionActiveEvent,
  type StudioEvent,
  type StudioProjectRef,
} from './events.js';
import { projectWaitingGenerationPreviews } from './generation-preview-requests.js';

const now = new Date('2026-11-17T12:00:00.000Z');
const urbanBasilica: StudioProjectRef = { name: 'urban-basilica', id: 'project_urban', storageRoot: '/projects' };
const harborFilm: StudioProjectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };
let nextId = 0;

function minutesAgo(minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

function tabActivity(
  browserSessionId: string,
  activityKind: StudioBrowserSessionActiveEvent['activityKind'],
  project: StudioProjectRef,
  createdAt: string
): StudioEvent {
  nextId += 1;
  return {
    id: `studio_event_${nextId}`,
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt,
    type: 'studio.browserSessionActive',
    browserSessionId,
    activityKind,
    projectRef: project,
    focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
    source: { kind: 'studio', browserSessionId },
  };
}

function previewRequest(project: StudioProjectRef, createdAt: string): StudioEvent {
  nextId += 1;
  return {
    id: `studio_event_${nextId}`,
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt,
    type: 'studio.generationPreviewsRequested',
    projectRef: project,
    previews: [{
      kind: 'mediaGenerationPreview', documentPath: 'tmp/hero.json' as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
      prompt: 'Dawn over the nave', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
    }],
    source: { kind: 'cli', command: 'generation preview show' },
  };
}

function previewsShown(project: StudioProjectRef, requestEventIds: string[], createdAt: string): StudioEvent {
  nextId += 1;
  return {
    id: `studio_event_${nextId}`,
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt,
    type: 'studio.generationPreviewsShown',
    projectRef: project,
    requestEventIds,
    source: { kind: 'studio', browserSessionId: 'studio_browser_a' },
  };
}

/** Both tabs report once a minute, as idle Studio tabs do, for as many minutes as the log needs to pass its limit. */
function idleMinutes(count: number, endingMinutesAgo: number): StudioEvent[] {
  return Array.from({ length: count }, (_, index) => {
    const at = minutesAgo(endingMinutesAgo + count - index - 1);
    return [
      tabActivity('studio_browser_a', 'visible', urbanBasilica, at),
      tabActivity('studio_browser_b', 'visible', harborFilm, at),
    ];
  }).flat();
}

function retainedEvents(log: StudioEvent[]): StudioEvent[] {
  const retained = selectRetainedStudioEvents(log, now);
  return log.filter((_, index) => retained.has(index));
}

describe('Studio event retention', () => {
  it('keeps the newest events and drops a tab gone for more than a day', () => {
    const log = Array.from({ length: 3_000 }, (_, index) => tabActivity('studio_browser_gone', 'heartbeat', urbanBasilica, minutesAgo(3_000 - index + 24 * 60)));

    const retained = selectRetainedStudioEvents(log, now);

    expect(retained.size).toBe(STUDIO_EVENT_STORE_KEPT_EVENTS);
    expect(Math.min(...retained)).toBe(1_000);
  });

  it('keeps the tab the person engaged last as the current one, after hours of idle reports from both tabs', () => {
    const log = [
      tabActivity('studio_browser_b', 'focused', harborFilm, minutesAgo(1_400)),
      tabActivity('studio_browser_a', 'focused', urbanBasilica, minutesAgo(1_399)),
      ...idleMinutes(1_300, 0),
    ];
    expect(findLiveMovieStudioFocus(log, now)?.projectRef).toEqual(urbanBasilica);

    const kept = retainedEvents(log);

    expect(kept.length).toBeLessThan(log.length);
    expect(findLiveMovieStudioFocus(kept, now)?.projectRef).toEqual(urbanBasilica);
  });

  it('keeps the same current tab when the person engaged the other tab last', () => {
    const log = [
      tabActivity('studio_browser_a', 'focused', urbanBasilica, minutesAgo(1_400)),
      tabActivity('studio_browser_b', 'focused', harborFilm, minutesAgo(1_399)),
      ...idleMinutes(1_300, 0),
    ];

    expect(findLiveMovieStudioFocus(retainedEvents(log), now)?.projectRef).toEqual(harborFilm);
  });

  it('keeps a tab that was never engaged ranked by its first report', () => {
    const log = [
      tabActivity('studio_browser_a', 'visible', urbanBasilica, minutesAgo(1_400)),
      tabActivity('studio_browser_b', 'heartbeat', harborFilm, minutesAgo(1_399)),
      ...idleMinutes(1_300, 0),
    ];
    const current = findLiveMovieStudioFocus(log, now)?.projectRef;

    expect(findLiveMovieStudioFocus(retainedEvents(log), now)?.projectRef).toEqual(current);
  });

  it('keeps which project each live tab is on, for preview delivery', () => {
    const log = [
      tabActivity('studio_browser_a', 'focused', urbanBasilica, minutesAgo(1_400)),
      ...idleMinutes(1_300, 0),
    ];
    const kept = retainedEvents(log);

    expect(hasLiveBrowserSessionOnProject(kept, urbanBasilica.id, now)).toBe(true);
    expect(hasLiveBrowserSessionOnProject(kept, harborFilm.id, now)).toBe(true);
  });

  it('keeps a preview request no tab has shown, and drops one a tab showed', () => {
    const waiting = previewRequest(urbanBasilica, minutesAgo(1_500));
    const shown = previewRequest(urbanBasilica, minutesAgo(1_499));
    const log = [
      waiting,
      shown,
      previewsShown(urbanBasilica, [shown.id], minutesAgo(1_498)),
      ...idleMinutes(1_300, 0),
    ];
    const kept = retainedEvents(log);

    expect(kept).toContain(waiting);
    expect(kept).not.toContain(shown);
    expect(projectWaitingGenerationPreviews(kept, urbanBasilica.id)).toEqual(projectWaitingGenerationPreviews(log, urbanBasilica.id));
  });

  it('passes over entries that no longer pass validation', () => {
    const log: (StudioEvent | null)[] = [null, tabActivity('studio_browser_a', 'focused', urbanBasilica, minutesAgo(5))];

    expect(selectRetainedStudioEvents(log, now)).toEqual(new Set([0, 1]));
  });
});
