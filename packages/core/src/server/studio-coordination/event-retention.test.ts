import { describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import { STUDIO_EVENT_STORE_KEPT_EVENTS } from '../account-state/account-state-store.js';
import { selectRetainedStudioEvents } from './event-retention.js';
import { STUDIO_COORDINATION_EVENT_VERSION, type StudioEvent, type StudioProjectRef } from './events.js';
import { projectWaitingGenerationPreviews } from './generation-preview-requests.js';

const urbanBasilica: StudioProjectRef = { name: 'urban-basilica', id: 'project_urban', storageRoot: '/projects' };
let nextId = 0;

function envelope() {
  nextId += 1;
  return { id: `studio_event_${nextId}`, version: STUDIO_COORDINATION_EVENT_VERSION, createdAt: new Date().toISOString() };
}

function resourcesChanged(): StudioEvent {
  return { ...envelope(), type: 'studio.projectResourcesChanged', projectRef: urbanBasilica, resourceKeys: ['project-library'], source: { kind: 'cli', command: 'test' } };
}

function previewRequest(): StudioEvent {
  return {
    ...envelope(),
    type: 'studio.generationPreviewsRequested',
    projectRef: urbanBasilica,
    previews: [{
      kind: 'mediaGenerationPreview', documentPath: 'tmp/hero.json' as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
      prompt: 'Dawn over the nave', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
    }],
    source: { kind: 'cli', command: 'generation preview show' },
  };
}

function previewsShown(requestEventIds: string[]): StudioEvent {
  return { ...envelope(), type: 'studio.generationPreviewsShown', projectRef: urbanBasilica, requestEventIds, source: { kind: 'studio', browserSessionId: 'studio_browser_a' } };
}

function changes(count: number): StudioEvent[] {
  return Array.from({ length: count }, resourcesChanged);
}

describe('Studio event retention', () => {
  it('keeps the newest events', () => {
    const retained = selectRetainedStudioEvents(changes(3_000));

    expect(retained.size).toBe(STUDIO_EVENT_STORE_KEPT_EVENTS);
    expect(Math.min(...retained)).toBe(1_000);
  });

  it('keeps a preview request no tab has shown, and drops one a tab showed', () => {
    const waiting = previewRequest();
    const shown = previewRequest();
    const log = [waiting, shown, previewsShown([shown.id]), ...changes(2_600)];
    const retained = selectRetainedStudioEvents(log);
    const kept = log.filter((_, index) => retained.has(index));

    expect(kept).toContain(waiting);
    expect(kept).not.toContain(shown);
    expect(projectWaitingGenerationPreviews(kept, urbanBasilica.id)).toEqual(projectWaitingGenerationPreviews(log, urbanBasilica.id));
  });

  it('passes over entries that no longer pass validation', () => {
    expect(selectRetainedStudioEvents([null, resourcesChanged()])).toEqual(new Set([0, 1]));
  });
});
