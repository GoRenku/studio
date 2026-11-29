import { describe, expect, it } from 'vitest';
import {
  STUDIO_EVENT_STORE_COMPACTION_SLACK,
  STUDIO_EVENT_STORE_KEPT_EVENTS,
  personalModelGuideDocumentName,
  type AccountDocumentName,
  type AccountStateStore,
} from '../account-state/account-state-store.js';
import type { ProjectRelativePath } from '../../client/index.js';
import { STUDIO_COORDINATION_EVENT_VERSION, type StudioEvent } from '../studio-coordination/events.js';

const contractProject = { name: 'harbor-film', id: 'project_contract', storageRoot: '/projects' };

/** A valid Studio event; `index` makes its id unique. */
function resourcesChanged(index: number): StudioEvent {
  return {
    id: `studio_event_contract_${index}`,
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt: new Date().toISOString(),
    type: 'studio.projectResourcesChanged',
    projectRef: contractProject,
    resourceKeys: ['project-library'],
    source: { kind: 'cli', command: 'contract' },
  };
}

/** A preview request no tab has shown yet. */
function waitingPreviewRequest(): StudioEvent {
  return {
    id: 'studio_event_contract_waiting_preview',
    version: STUDIO_COORDINATION_EVENT_VERSION,
    createdAt: new Date().toISOString(),
    type: 'studio.generationPreviewsRequested',
    projectRef: contractProject,
    previews: [{
      kind: 'mediaGenerationPreview', documentPath: 'tmp/hero.json' as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
      prompt: 'Dawn', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
    }],
    source: { kind: 'cli', command: 'generation preview show' },
  };
}

/**
 * Behavior every AccountStateStore implementation shares. `openStore` gives
 * the state of an account that has written nothing yet.
 */
export function describeAccountStateStoreContract(name: string, openStore: () => Promise<AccountStateStore>): void {
  describe(`${name}: AccountStateStore contract`, () => {
    it('writes, updates and removes each document whole', async () => {
      const store = await openStore();
      const guide = personalModelGuideDocumentName('b'.repeat(64));
      await expect(store.readDocument('starNote')).resolves.toBeNull();
      await store.writeDocument('starNote', 'first\n');
      await store.writeDocument(guide, '# Guide\n');
      await expect(store.updateDocument('starNote', (current) => `${current}second\n`)).resolves.toBe('first\nsecond\n');
      await expect(store.updateDocument('currentProject', (current) => (current === null ? 'created' : 'unexpected'))).resolves.toBe('created');
      await expect(store.readDocument('starNote')).resolves.toBe('first\nsecond\n');
      await expect(store.readDocument(guide)).resolves.toBe('# Guide\n');

      await store.removeDocument('starNote');
      await store.removeDocument('starNote');
      await expect(store.readDocument('starNote')).resolves.toBeNull();
      await expect(store.readDocument(guide)).resolves.toBe('# Guide\n');
    });

    it('leaves a document unchanged when its update throws', async () => {
      const store = await openStore();
      for (const documentName of ['currentProject', 'personalMediaModelLibrary'] as const) {
        await store.writeDocument(documentName, 'kept');
        await expect(store.updateDocument(documentName, () => {
          throw new Error('refused');
        })).rejects.toThrow('refused');
        await expect(store.readDocument(documentName)).resolves.toBe('kept');
      }
    });

    it('refuses names that do not name an account document', async () => {
      const store = await openStore();
      for (const badName of ['personalModelGuide/../../config', 'settings']) {
        await expect(store.readDocument(badName as AccountDocumentName)).rejects.toMatchObject({ code: 'CORE_ACCOUNT_DOCUMENT_NAME_INVALID' });
      }
    });

    it('reads Studio events after a cursor it gave, and refuses other cursors', async () => {
      const store = await openStore();
      await expect(store.studioEvents.read()).resolves.toEqual({ events: [], nextCursor: '0', warnings: [], resetCursor: false });
      await store.studioEvents.append(resourcesChanged(1));
      const first = await store.studioEvents.read();
      expect(first.events.map((event) => event.id)).toEqual(['studio_event_contract_1']);
      await store.studioEvents.append(resourcesChanged(2));
      const second = await store.studioEvents.read({ after: first.nextCursor });
      expect(second).toMatchObject({ resetCursor: false, warnings: [] });
      expect(second.events.map((event) => event.id)).toEqual(['studio_event_contract_2']);
      await expect(store.studioEvents.read({ after: second.nextCursor })).resolves.toMatchObject({ events: [], nextCursor: second.nextCursor });
      await expect(store.studioEvents.read({ after: 'not-a-cursor' })).rejects.toMatchObject({ code: 'STUDIO_COORDINATION002' });
      await expect(store.studioEvents.append({ id: 'incomplete' } as unknown as StudioEvent)).rejects.toMatchObject({ code: 'STUDIO_COORDINATION003' });
    });

    it('continues from the end when a cursor is past it', async () => {
      const store = await openStore();
      const empty = await store.studioEvents.read({ after: '987654321' });
      expect(empty).toMatchObject({ events: [], resetCursor: true });
      await store.studioEvents.append(resourcesChanged(1));
      const first = await store.studioEvents.read();
      const reset = await store.studioEvents.read({ after: '987654321' });
      expect(reset).toEqual({ events: [], nextCursor: first.nextCursor, warnings: [], resetCursor: true });
      await store.studioEvents.append(resourcesChanged(2));
      const after = await store.studioEvents.read({ after: reset.nextCursor });
      expect(after.events.map((event) => event.id)).toEqual(['studio_event_contract_2']);
    });

    it('compacts to the newest events only once the log has grown well past them', async () => {
      const store = await openStore();
      await expect(store.studioEvents.compact()).resolves.toEqual({ compacted: false, keptEvents: 0, removedEvents: 0 });
      const limit = STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;
      for (let index = 1; index <= limit; index += 1) {
        await store.studioEvents.append(resourcesChanged(index));
      }
      await expect(store.studioEvents.compact()).resolves.toEqual({ compacted: false, keptEvents: limit, removedEvents: 0 });
      await store.studioEvents.append(resourcesChanged(limit + 1));
      // A store may compact when that append takes it past the limit; either way compaction leaves the newest events.
      await store.studioEvents.compact();
      const { events } = await store.studioEvents.read();
      expect(events).toHaveLength(STUDIO_EVENT_STORE_KEPT_EVENTS);
      expect(events[0]?.id).toBe(`studio_event_contract_${STUDIO_EVENT_STORE_COMPACTION_SLACK + 2}`);
      expect(events.at(-1)?.id).toBe(`studio_event_contract_${limit + 1}`);
    });

    it('keeps a preview request no tab has shown through compaction', async () => {
      const store = await openStore();
      await store.studioEvents.append(waitingPreviewRequest());
      const limit = STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;
      for (let index = 1; index <= limit; index += 1) {
        await store.studioEvents.append(resourcesChanged(index));
      }
      await store.studioEvents.compact();
      const { events } = await store.studioEvents.read();
      expect(events).toHaveLength(STUDIO_EVENT_STORE_KEPT_EVENTS + 1);
      expect(events[0]?.id).toBe('studio_event_contract_waiting_preview');
      expect(events[1]?.id).toBe(`studio_event_contract_${STUDIO_EVENT_STORE_COMPACTION_SLACK + 1}`);
    });

    it('knows no Studio tabs before one connects', async () => {
      const store = await openStore();
      await expect(store.studioBrowserSessions.list()).resolves.toEqual([]);
    });

    it('summarizes the Studio event log', async () => {
      const store = await openStore();
      await expect(store.studioEvents.summary()).resolves.toMatchObject({ exists: false, lineCount: 0, invalidEventCount: 0, warningCount: 0 });
      await store.studioEvents.append(resourcesChanged(1));
      await store.studioEvents.append(resourcesChanged(2));
      await expect(store.studioEvents.summary()).resolves.toMatchObject({ exists: true, lineCount: 2, invalidEventCount: 0, warningCount: 0 });
    });
  });
}
