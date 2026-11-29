import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MediaGenerationPreviewResource, ProjectRelativePath } from '../../client/index.js';
import { createStudioCoordinationService, type StudioCoordinationService } from './service.js';
import type { StudioProjectRef } from './events.js';
import { recordStudioTab } from '../testing/studio-browser-sessions.js';

const projectRef: StudioProjectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };
const otherProjectRef: StudioProjectRef = { name: 'tower-film', id: 'project_tower', storageRoot: '/projects' };
const cli = { kind: 'cli', command: 'generation preview show' } as const;

function preview(documentPath: string, prompt: string): MediaGenerationPreviewResource {
  return {
    kind: 'mediaGenerationPreview', documentPath: documentPath as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
    prompt, references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
  };
}

describe('Studio Preview delivery', () => {
  let coordination: StudioCoordinationService;
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-preview-delivery-'));
    coordination = createStudioCoordinationService({ homeDir });
  });

  /** A visible tab on the project; `lostSecondsAgo` makes it a tab whose connection was lost that long ago. */
  async function tabOn(browserSessionId: string, project: StudioProjectRef | undefined, lostSecondsAgo?: number) {
    await recordStudioTab({ homeDir }, {
      browserSessionId,
      engagement: 'visible',
      projectRef: project,
      focus: project ? { screen: 'movieStudio', selection: { type: 'storyArc' } } : { screen: 'projectLibrary' },
      ...(lostSecondsAgo === undefined ? {} : { connection: 'lost', closedAt: new Date(Date.now() - lostSecondsAgo * 1000).toISOString() }),
    });
  }

  it('F5: waits when no Studio tab is open', async () => {
    const result = await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/a.json', 'Dawn')], source: cli });

    expect(result.delivery).toBe('waiting');
    expect(result.event).toMatchObject({ type: 'studio.generationPreviewsRequested', projectRef });
  });

  it('G4: is delivered only to a live tab on the request\'s project', async () => {
    await tabOn('studio_browser_library', undefined);
    await tabOn('studio_browser_other', otherProjectRef);
    await tabOn('studio_browser_gone', projectRef, 121);
    expect((await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/a.json', 'Dawn')], source: cli })).delivery).toBe('waiting');

    await tabOn('studio_browser_here', projectRef);
    expect((await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/b.json', 'Dusk')], source: cli })).delivery).toBe('delivered');
  });

  it('G4: a tab that left the project for the Project Library no longer receives it', async () => {
    await tabOn('studio_browser_one', projectRef);
    await tabOn('studio_browser_one', undefined);

    expect((await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/a.json', 'Dawn')], source: cli })).delivery).toBe('waiting');
  });

  it('G4: keeps a project\'s requests waiting until a tab shows them, with each request document once', async () => {
    const first = await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/a.json', 'Dawn'), preview('tmp/b.json', 'Dusk')], source: cli });
    await coordination.requestGenerationPreviews({ projectRef: otherProjectRef, previews: [preview('tmp/z.json', 'Elsewhere')], source: cli });
    const second = await coordination.requestGenerationPreviews({ projectRef, previews: [preview('tmp/a.json', 'Dawn, revised')], source: cli });

    const waiting = await coordination.readWaitingGenerationPreviews(projectRef.id);

    expect(waiting.requestEventIds).toEqual([first.event.id, second.event.id]);
    expect(waiting.previews.map((entry) => [entry.documentPath, entry.prompt])).toEqual([
      ['tmp/b.json', 'Dusk'],
      ['tmp/a.json', 'Dawn, revised'],
    ]);

    await coordination.appendStudioEvent({
      type: 'studio.generationPreviewsShown', projectRef, requestEventIds: waiting.requestEventIds,
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    });

    await expect(coordination.readWaitingGenerationPreviews(projectRef.id)).resolves.toEqual({ requestEventIds: [], previews: [] });
    expect((await coordination.readWaitingGenerationPreviews(otherProjectRef.id)).previews).toHaveLength(1);
  });

  it('refuses a shown acknowledgement that names no request', async () => {
    await expect(coordination.appendStudioEvent({
      type: 'studio.generationPreviewsShown', projectRef, requestEventIds: [],
      source: { kind: 'studio' },
    })).rejects.toMatchObject({
      code: 'STUDIO_COORDINATION003',
      issues: [expect.objectContaining({ location: expect.objectContaining({ path: ['requestEventIds'] }) })],
    });
  });
});
