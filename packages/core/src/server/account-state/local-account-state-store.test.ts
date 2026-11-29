import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STUDIO_COORDINATION_EVENT_VERSION } from '../studio-coordination/events.js';
import { describeAccountStateStoreContract } from '../testing/account-state-store-contract.js';
import { personalModelGuideDocumentName, type AccountDocumentName } from './account-state-store.js';
import { LocalAccountStateStore } from './local-account-state-store.js';

const routeKey = 'a'.repeat(64);
let homeDir: string;
let store: LocalAccountStateStore;

beforeEach(async () => {
  homeDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-account-state-')));
  store = new LocalAccountStateStore({ homeDir });
});
afterEach(async () => {
  await fs.rm(homeDir, { recursive: true, force: true });
});

describeAccountStateStoreContract('LocalAccountStateStore', async () => new LocalAccountStateStore({ homeDir }));

describe('local account state store', () => {
  it('keeps each document in the file Renku has always used for it', () => {
    const configDir = path.join(homeDir, '.config', 'renku');
    const stateDir = path.join(homeDir, '.local', 'state', 'renku');
    const locations: Array<[AccountDocumentName, string]> = [
      ['renkuConfig', path.join(configDir, 'config.yaml')],
      ['currentProject', path.join(stateDir, 'current-project.json')],
      ['defaultModelListSource', path.join(stateDir, 'default-model-list-source.json')],
      ['starNote', path.join(stateDir, 'star-note.json')],
      ['personalMediaModelLibrary', path.join(configDir, 'model-library', 'library.json')],
      [personalModelGuideDocumentName(routeKey), path.join(configDir, 'model-library', 'guides', `${routeKey}.md`)],
    ];
    for (const [name, location] of locations) {
      expect(store.documentLocation(name)).toBe(location);
    }
  });

  it('writes, updates and removes a document whole, leaving no temporary files', async () => {
    await expect(store.readDocument('starNote')).resolves.toBeNull();
    await store.writeDocument('starNote', 'first\n');
    await expect(store.updateDocument('starNote', (current) => `${current}second\n`)).resolves.toBe('first\nsecond\n');
    await expect(store.readDocument('starNote')).resolves.toBe('first\nsecond\n');
    expect(await fs.readdir(path.dirname(store.documentLocation('starNote')))).toEqual(['star-note.json']);

    await store.removeDocument('starNote');
    await store.removeDocument('starNote');
    await expect(store.readDocument('starNote')).resolves.toBeNull();
  });

  it('leaves a document unchanged when its update throws', async () => {
    for (const name of ['currentProject', 'personalMediaModelLibrary'] as const) {
      await store.writeDocument(name, 'kept');
      await expect(store.updateDocument(name, () => {
        throw new Error('refused');
      })).rejects.toThrow('refused');
      await expect(store.readDocument(name)).resolves.toBe('kept');
    }
    expect(await fs.readdir(path.dirname(store.documentLocation('personalMediaModelLibrary')))).toEqual(['library.json']);
  });

  it('refuses a folder where a document belongs', async () => {
    await fs.mkdir(store.documentLocation('currentProject'), { recursive: true });
    await expect(store.readDocument('currentProject')).rejects.toMatchObject({ code: 'CORE_ACCOUNT_DOCUMENT_NOT_A_FILE' });
  });

  it('refuses a personal model guide that is not named by a route key', async () => {
    expect(() => personalModelGuideDocumentName('../library')).toThrow(expect.objectContaining({ code: 'CORE_ACCOUNT_DOCUMENT_NAME_INVALID' }));
    await expect(store.readDocument('personalModelGuide/../../config')).rejects.toMatchObject({ code: 'CORE_ACCOUNT_DOCUMENT_NAME_INVALID' });
  });

  it('appends, reads and summarizes the Studio event log in its file', async () => {
    await store.studioEvents.append({
      id: 'studio_event_one',
      version: STUDIO_COORDINATION_EVENT_VERSION,
      createdAt: new Date().toISOString(),
      type: 'studio.projectResourcesChanged',
      projectRef: { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' },
      resourceKeys: ['project-library'],
      source: { kind: 'cli', command: 'test' },
    });
    const { events, nextCursor } = await store.studioEvents.read();
    expect(events.map((event) => event.id)).toEqual(['studio_event_one']);
    await expect(store.studioEvents.read({ after: nextCursor })).resolves.toMatchObject({ events: [], resetCursor: false });
    await expect(store.studioEvents.summary()).resolves.toEqual({
      path: path.join(homeDir, '.local', 'state', 'renku', 'studio-event-log.jsonl'),
      exists: true,
      lineCount: 1,
      invalidEventCount: 0,
      warningCount: 0,
    });
  });
});
