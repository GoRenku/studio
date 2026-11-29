import type { ProjectRelativePath } from '@gorenku/studio-core/client';
import {
  STUDIO_EVENT_STORE_COMPACTION_SLACK,
  STUDIO_EVENT_STORE_KEPT_EVENTS,
  type StudioEvent,
} from '@gorenku/studio-core/server';
import { describeAccountStateStoreContract } from '@gorenku/studio-core/testing/account-state-store-contract';
import { describe, expect, it } from 'vitest';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { AccountObjectStateStore } from './account-object-state-store.js';
import { AccountStateClient, type AccountStateRpc } from './account-state-client.js';
import { noStudioConnections } from '../testing/no-studio-connections.js';

/** The AccountObject's answers, with arguments and results copied as an RPC call would. */
function inProcessRpc(store: AccountObjectStateStore): AccountStateRpc {
  const copy = <T>(value: T): T => structuredClone(value);
  return {
    readDocument: async (name) => copy(await store.readDocument(copy(name))),
    writeDocument: async (name, text) => await store.writeDocument(copy(name), copy(text)),
    removeDocument: async (name) => await store.removeDocument(copy(name)),
    replaceDocumentIfUnchanged: async (name, expected, text) => copy(await store.replaceDocumentIfUnchanged(copy(name), copy(expected), copy(text))),
    appendStudioEvent: async (event) => await store.studioEvents.append(copy(event)),
    readStudioEvents: async (input) => copy(await store.studioEvents.read(copy(input))),
    compactStudioEvents: async () => copy(await store.studioEvents.compact()),
    summarizeStudioEvents: async () => copy(await store.studioEvents.summary()),
    listStudioBrowserSessions: async () => copy(await store.studioBrowserSessions.list()),
  };
}

function openAccountObjectStore() {
  const storage = sqliteDurableStorage();
  return { storage, store: new AccountObjectStateStore({ storage, accountId: 'acct-a', sockets: noStudioConnections }) };
}

const harborFilm = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/renku-cloud/acct-a' };

/** A resource change, which compaction keeps only among the newest events. */
function resourcesChanged(index: number): StudioEvent {
  return {
    id: `studio_event_${index}`,
    version: '0.1.0',
    createdAt: new Date().toISOString(),
    type: 'studio.projectResourcesChanged',
    projectRef: harborFilm,
    resourceKeys: ['project-library'],
    source: { kind: 'cli', command: 'test' },
  };
}

describeAccountStateStoreContract('AccountObjectStateStore', async () => openAccountObjectStore().store);
describeAccountStateStoreContract('AccountStateClient', async () => new AccountStateClient({ rpc: inProcessRpc(openAccountObjectStore().store), accountId: 'acct-a' }));

describe('account state in the AccountObject', () => {
  it('shows where each document and the event log live', async () => {
    const { store } = openAccountObjectStore();
    const client = new AccountStateClient({ rpc: inProcessRpc(store), accountId: 'acct-a' });
    expect(store.documentLocation('renkuConfig')).toBe('durable-object://acct-a/account_document/renkuConfig');
    expect(client.documentLocation('starNote')).toBe('durable-object://acct-a/account_document/starNote');
    await expect(client.studioEvents.summary()).resolves.toMatchObject({ path: 'durable-object://acct-a/studio_event_log' });
  });

  it('skips a stored event that no longer passes validation, with one warning', async () => {
    const { storage, store } = openAccountObjectStore();
    await store.studioEvents.append(resourcesChanged(1));
    storage.sql.exec("INSERT INTO studio_event_log (event_json, created_ms) VALUES ('{\"type\":\"studio.retired\"}', 0)");
    await store.studioEvents.append(resourcesChanged(3));

    const read = await store.studioEvents.read();
    expect(read.events.map((event) => event.id)).toEqual(['studio_event_1', 'studio_event_3']);
    expect(read.nextCursor).toBe('3');
    expect(read.warnings).toEqual([expect.objectContaining({ code: 'STUDIO_COORDINATION007', severity: 'warning', message: expect.stringMatching(/Skipped 1 invalid/) })]);
    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: 3, invalidEventCount: 1, warningCount: 1 });
  });

  it('compacts itself when an append takes the log past its limit, and keeps a cursor from before that valid', async () => {
    const { store } = openAccountObjectStore();
    const limit = STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;
    for (let index = 1; index <= limit; index += 1) {
      await store.studioEvents.append(resourcesChanged(index));
    }
    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: limit });
    const total = limit + 1;
    const nearEnd = String(total - 2);
    await store.studioEvents.append(resourcesChanged(total));

    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: STUDIO_EVENT_STORE_KEPT_EVENTS });
    const oldest = (await store.studioEvents.read()).events[0];
    expect(oldest?.id).toBe(`studio_event_${STUDIO_EVENT_STORE_COMPACTION_SLACK + 2}`);
    const read = await store.studioEvents.read({ after: nearEnd });
    expect(read).toMatchObject({ resetCursor: false, nextCursor: String(total) });
    expect(read.events.map((event) => event.id)).toEqual([`studio_event_${total - 1}`, `studio_event_${total}`]);
  });

  it('keeps a preview request no tab has shown through compaction, and compacts again only once the log has grown by the slack', async () => {
    const { store } = openAccountObjectStore();
    await store.studioEvents.append({
      id: 'studio_event_waiting_preview',
      version: '0.1.0',
      createdAt: new Date().toISOString(),
      type: 'studio.generationPreviewsRequested',
      projectRef: harborFilm,
      previews: [{
        kind: 'mediaGenerationPreview', documentPath: 'tmp/hero.json' as ProjectRelativePath, provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
        prompt: 'Dawn', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
      }],
      source: { kind: 'cli', command: 'generation preview show' },
    });
    const limit = STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;
    for (let index = 1; index <= limit; index += 1) {
      await store.studioEvents.append(resourcesChanged(index));
    }
    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: STUDIO_EVENT_STORE_KEPT_EVENTS + 1 });
    expect((await store.studioEvents.read()).events[0]?.id).toBe('studio_event_waiting_preview');

    for (let index = limit + 1; index <= limit + STUDIO_EVENT_STORE_COMPACTION_SLACK; index += 1) {
      await store.studioEvents.append(resourcesChanged(index));
    }
    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: limit + 1 });
    await store.studioEvents.append(resourcesChanged(limit + STUDIO_EVENT_STORE_COMPACTION_SLACK + 1));
    await expect(store.studioEvents.summary()).resolves.toMatchObject({ lineCount: STUDIO_EVENT_STORE_KEPT_EVENTS + 1 });
  });

  it('updates a document through the client again when another write lands first, and gives up when writes keep landing', async () => {
    const { store } = openAccountObjectStore();
    const rpc = inProcessRpc(store);
    let interruptions = 1;
    const racing: AccountStateRpc = {
      ...rpc,
      replaceDocumentIfUnchanged: async (name, expected, text) => {
        if (interruptions > 0) {
          interruptions -= 1;
          await store.writeDocument(name, `${expected ?? ''}+other`);
        }
        return await rpc.replaceDocumentIfUnchanged(name, expected, text);
      },
    };
    const client = new AccountStateClient({ rpc: racing, accountId: 'acct-a' });
    await store.writeDocument('starNote', 'first');
    await expect(client.updateDocument('starNote', (current) => `${current}+mine`)).resolves.toBe('first+other+mine');
    await expect(store.readDocument('starNote')).resolves.toBe('first+other+mine');

    interruptions = Number.POSITIVE_INFINITY;
    await expect(client.updateDocument('starNote', (current) => `${current}+mine`)).rejects.toMatchObject({ code: 'CLOUD_ACCOUNT_DOCUMENT_CONTENDED' });
  });
});
