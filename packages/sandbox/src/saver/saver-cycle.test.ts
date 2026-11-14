import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileHashCache, emptyProjectSaveState, listProjectFileEntries, writeProjectSave, type CloudStorageClient, type SaveRecord, type SavedFileList } from '@gorenku/studio-core/server/cloud-saves';
import { readLayerChanges } from '../project-folders/layer-changes.js';
import { restoreProjects } from './restore.js';
import { mirrorTemporaryFiles, saveProject } from './save-cycle.js';
import type { SandboxProjectState } from './sandbox-project-state.js';
import { packAccountFolders, unpackAccountFolders } from './settings-archive.js';

/** In-memory stand-in for the front door's storage API, with the same compare-and-swap rule. */
class MemoryStorage {
  stored = new Map<string, Buffer>();
  pieces = new Map<string, Buffer>();
  latest = new Map<string, SaveRecord>();
  temporary = new Map<string, { body: Buffer; modifiedAt: string }>();
  failRecord = false;
  storedReads = 0;

  client(): CloudStorageClient {
    return {
      listProjects: async () => [...this.latest.entries()].map(([projectId, latest]) => ({ projectId, latest })),
      hasStoredFile: async (_projectId: string, hash: string) => this.stored.has(hash),
      putStoredFile: async (_projectId: string, hash: string, body: Buffer) => void this.stored.set(hash, body),
      createStoredFileUpload: async () => 'upload-1',
      putStoredFilePart: async (_projectId: string, hash: string, _uploadId: string, partNumber: number, body: Buffer) => {
        this.stored.set(`${hash}#${partNumber}`, body);
        return { partNumber, etag: `part-${partNumber}` };
      },
      completeStoredFileUpload: async (_projectId: string, hash: string, _uploadId: string, parts: { partNumber: number }[]) => {
        this.stored.set(hash, Buffer.concat(parts.map((part) => this.stored.get(`${hash}#${part.partNumber}`)!)));
      },
      openStoredFile: async (_projectId: string, hash: string) => {
        this.storedReads += 1;
        return new Response(this.stored.get(hash)).body!;
      },
      putSavePiece: async (projectId: string, saveId: string, piece: string, body: Buffer) => void this.pieces.set(`${projectId}/${saveId}/${piece}`, body),
      getSavePiece: async (projectId: string, saveId: string, piece: string) => this.pieces.get(`${projectId}/${saveId}/${piece}`)!,
      recordSave: async (projectId: string, saveId: string, input: { expectedLatest: string | null; projectFolder: string; fileCount: number; totalBytes: number }) => {
        if (this.failRecord) throw new Error('connection lost');
        if ((this.latest.get(projectId)?.saveId ?? null) !== input.expectedLatest) throw new Error('FRONT_DOOR_SAVE_LATEST_CHANGED');
        const record = { saveId, projectId, projectFolder: input.projectFolder, createdAt: new Date().toISOString(), fileCount: input.fileCount, totalBytes: input.totalBytes };
        this.latest.set(projectId, record);
        return record;
      },
      listTemporaryFiles: async () => [...this.temporary.entries()].map(([entryPath, entry]) => ({ path: entryPath, size: entry.body.length, modifiedAt: entry.modifiedAt })),
      putTemporaryFile: async (_projectId: string, relativePath: string, body: Buffer, modifiedAt: string) => void this.temporary.set(relativePath, { body, modifiedAt }),
      deleteTemporaryFile: async (_projectId: string, relativePath: string) => void this.temporary.delete(relativePath),
      openTemporaryFile: async (_projectId: string, relativePath: string) => new Response(this.temporary.get(relativePath)!.body).body!,
    } as unknown as CloudStorageClient;
  }
}

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-saver-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

async function writeFiles(folder: string, files: Record<string, string>): Promise<void> {
  for (const [relativePath, content] of Object.entries(files)) {
    await fs.mkdir(path.join(folder, path.dirname(relativePath)), { recursive: true });
    await fs.writeFile(path.join(folder, relativePath), content);
  }
}

async function createDatabase(folder: string): Promise<void> {
  await fs.mkdir(path.join(folder, '.renku'), { recursive: true });
  const database = new Database(path.join(folder, '.renku', 'project.sqlite'));
  database.exec("create table project (id text primary key); insert into project values ('project_test')");
  database.close();
}

/** A project saved from a laptop-style folder, then restored into a sandbox the way a wake does, with the change layer folders beside it. */
async function wokenProject(storage: MemoryStorage) {
  const source = path.join(root, 'source', 'film');
  await createDatabase(source);
  await writeFiles(source, { 'cast/ada.md': 'Ada, a cartographer', 'cast/ben.md': 'Ben', 'locations/nave.png': 'nave' });
  const first = await writeProjectSave({ client: storage.client(), projectFolder: source, filesFolder: source, folderName: 'film', entries: await listProjectFileEntries(source, new FileHashCache()), state: emptyProjectSaveState('project_test') });
  storage.storedReads = 0;
  const storageRoot = path.join(root, 'Renku');
  const pin = { pinnedAt: Date.now(), projects: [{ projectFolder: 'film', projectId: 'project_test', saveId: first!.saveId, source: 'account' as const }] };
  const states = await restoreProjects(storage.client(), storageRoot, pin);
  const projectChanges = path.join(root, 'changes', 'film');
  const projectSavedView = path.join(root, 'saved', 'film');
  return { first: first!, state: states.get('film')!, storageRoot, projectFolder: path.join(storageRoot, 'film'), projectChanges, projectSavedView };
}

async function cycle(storage: MemoryStorage, project: { projectFolder: string; projectChanges: string; projectSavedView: string; state: SandboxProjectState }) {
  return {
    client: storage.client(),
    hashCache: new FileHashCache(),
    folderName: 'film',
    ...project,
    changes: await readLayerChanges(project.projectChanges),
  };
}

describe('restore', () => {
  it('restores the pinned database and file list and copies no project file', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    expect(await fs.stat(path.join(project.projectFolder, '.renku', 'project.sqlite'))).toBeTruthy();
    expect(project.state.latestSaveId).toBe(project.first.saveId);
    expect(project.state.savedFiles.map((entry) => entry.path)).toEqual(['cast/ada.md', 'cast/ben.md', 'locations/nave.png']);
    expect(storage.storedReads).toBe(0);
    await expect(fs.stat(path.join(project.projectFolder, 'cast', 'ada.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('skips the sample film while it is only shown from the sample library', async () => {
    const storage = new MemoryStorage();
    const states = await restoreProjects(storage.client(), path.join(root, 'Renku'), { pinnedAt: Date.now(), projects: [{ projectFolder: 'sample-project', projectId: 'project_sample', saveId: '20261113T000000000Z', source: 'sample-library' }] });
    expect(states.size).toBe(0);
  });
});

describe('save cycle', () => {
  it('makes no save while the change layer is empty', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    expect(await saveProject(await cycle(storage, project))).toBeNull();
  });

  it('saves the wake\'s files with the change layer applied, uploading only what changed', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    await writeFiles(project.projectChanges, { 'cast/ada.md': 'Ada, a cartographer of rivers', 'cast/cara.md': 'Cara', 'cast/.wh.ben.md': '' });
    const uploadedBefore = storage.stored.size;
    const saved = await saveProject(await cycle(storage, project));
    const fileList = JSON.parse(gunzipSync(storage.pieces.get(`project_test/${saved!.saveId}/file-list`)!).toString()) as SavedFileList;
    expect(fileList.files.map((file) => [file.path, file.hash])).toEqual([
      ['cast/ada.md', hashOf('Ada, a cartographer of rivers')],
      ['cast/cara.md', hashOf('Cara')],
      ['locations/nave.png', hashOf('nave')],
    ]);
    expect(storage.stored.size - uploadedBefore).toBe(2);
    expect(storage.storedReads).toBe(0);
    expect(await saveProject(await cycle(storage, project))).toBeNull();
  });

  it('keeps the previous save when recording fails, and records on the next cycle', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    await writeFiles(project.projectChanges, { 'cast/cara.md': 'Cara' });
    storage.failRecord = true;
    await expect(saveProject(await cycle(storage, project))).rejects.toThrow('connection lost');
    expect(storage.latest.get('project_test')!.saveId).toBe(project.first.saveId);
    storage.failRecord = false;
    expect((await saveProject(await cycle(storage, project)))!.saveId).not.toBe(project.first.saveId);
  });

  it('hides everything under a deleted or replaced saved folder', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    await writeFiles(project.projectChanges, { '.wh.cast': '', 'locations/.wh..wh..opq': '', 'locations/apse.png': 'apse' });
    const saved = await saveProject(await cycle(storage, project));
    const fileList = JSON.parse(gunzipSync(storage.pieces.get(`project_test/${saved!.saveId}/file-list`)!).toString()) as SavedFileList;
    expect(fileList.files.map((file) => file.path)).toEqual(['locations/apse.png']);
  });
});

describe('temporary files', () => {
  it('puts changed temporary files up and deletes those removed this wake', async () => {
    const storage = new MemoryStorage();
    const project = await wokenProject(storage);
    storage.temporary.set('notes/old.md', { body: Buffer.from('old'), modifiedAt: '2026-11-12T00:00:00.000Z' });
    storage.temporary.set('scratch/a.json', { body: Buffer.from('a'), modifiedAt: '2026-11-12T00:00:00.000Z' });
    storage.temporary.set('scratch/b.json', { body: Buffer.from('b'), modifiedAt: '2026-11-12T00:00:00.000Z' });
    await writeFiles(project.projectSavedView, { 'tmp/scratch/a.json': 'a', 'tmp/scratch/b.json': 'b', 'tmp/notes/old.md': 'old' });
    await writeFiles(project.projectChanges, { 'tmp/request.json': '{}', 'tmp/notes/.wh.old.md': '', 'tmp/.wh.scratch': '' });
    const huge = await fs.open(path.join(project.projectChanges, 'tmp', 'model.bin'), 'w');
    await huge.truncate(65 * 1024 ** 2);
    await huge.close();
    const first = await mirrorTemporaryFiles(await cycle(storage, project));
    expect(first).toMatchObject({ uploaded: 1, deleted: 3, skipped: ['model.bin'] });
    expect([...storage.temporary.keys()]).toEqual(['request.json']);

    await fs.rm(path.join(project.projectChanges, 'tmp', 'request.json'));
    expect(await mirrorTemporaryFiles(await cycle(storage, project))).toMatchObject({ uploaded: 0, deleted: 1 });
    expect([...storage.temporary.keys()]).toEqual([]);
  });
});

describe('account folders', () => {
  it('round-trips the settings, panel state, saved MCP sessions, current project and Studio events', async () => {
    const folders = {
      settings: path.join(root, 'settings'),
      panelState: path.join(root, 'panel-state'),
      mcpSessions: path.join(root, 'state', 'mcp-sessions'),
      currentProject: path.join(root, 'state', 'current-project.json'),
      studioEvents: path.join(root, 'state', 'studio-events.jsonl'),
    };
    await fs.mkdir(path.join(root, 'state'), { recursive: true });
    await fs.writeFile(folders.currentProject, '{"projectName":"film"}');
    await fs.writeFile(folders.studioEvents, '{"id":"studio_event_1"}\n');
    await fs.mkdir(path.join(folders.settings, 'model-library'), { recursive: true });
    await fs.writeFile(path.join(folders.settings, 'config.yaml'), 'storageRoot: /home/renku/Videos/Renku\n');
    await fs.writeFile(path.join(folders.settings, 'model-library', 'list.json'), '{}');
    await fs.mkdir(path.join(folders.panelState, 'casting-board'), { recursive: true });
    await fs.writeFile(path.join(folders.panelState, 'casting-board', 'session-1.v8'), 'state');
    await fs.mkdir(folders.mcpSessions, { recursive: true });
    await fs.writeFile(path.join(folders.mcpSessions, 'session-1.json'), '{"sessionId":"session-1"}');
    await fs.writeFile(path.join(folders.mcpSessions, 'session-2.json.123.writing'), 'half');
    const { archive, digest } = await packAccountFolders(folders);
    const copy = {
      settings: path.join(root, 'copy-settings'),
      panelState: path.join(root, 'copy-panel-state'),
      mcpSessions: path.join(root, 'copy-state', 'mcp-sessions'),
      currentProject: path.join(root, 'copy-state', 'current-project.json'),
      studioEvents: path.join(root, 'copy-state', 'studio-events.jsonl'),
    };
    await unpackAccountFolders(copy, archive);
    expect(await fs.readFile(path.join(copy.settings, 'config.yaml'), 'utf8')).toBe('storageRoot: /home/renku/Videos/Renku\n');
    expect(await fs.readFile(path.join(copy.panelState, 'casting-board', 'session-1.v8'), 'utf8')).toBe('state');
    expect(await fs.readdir(copy.mcpSessions)).toEqual(['session-1.json']);
    expect(await fs.readFile(path.join(copy.mcpSessions, 'session-1.json'), 'utf8')).toBe('{"sessionId":"session-1"}');
    expect(await fs.readFile(copy.currentProject, 'utf8')).toBe('{"projectName":"film"}');
    expect(await fs.readFile(copy.studioEvents, 'utf8')).toBe('{"id":"studio_event_1"}\n');
    expect((await packAccountFolders(copy)).digest).toBe(digest);
    await expect(unpackAccountFolders(copy, gzipSync(JSON.stringify({ version: 1, files: [{ entry: 'settings', path: '../escape', content: '' }] })))).rejects.toMatchObject({ code: 'SANDBOX_SETTINGS_ARCHIVE_INVALID' });
  });

  it('packs an account that has no Studio events or MCP sessions yet', async () => {
    const folders = {
      settings: path.join(root, 'settings'),
      panelState: path.join(root, 'panel-state'),
      mcpSessions: path.join(root, 'state', 'mcp-sessions'),
      currentProject: path.join(root, 'state', 'current-project.json'),
      studioEvents: path.join(root, 'state', 'studio-events.jsonl'),
    };
    await fs.mkdir(folders.settings, { recursive: true });
    await fs.writeFile(path.join(folders.settings, 'config.yaml'), 'storageRoot: /home/renku/Videos/Renku\n');
    const copy = { ...folders, settings: path.join(root, 'copy-settings'), studioEvents: path.join(root, 'copy-state', 'studio-events.jsonl') };
    await unpackAccountFolders(copy, (await packAccountFolders(folders)).archive);
    expect(await fs.readFile(path.join(copy.settings, 'config.yaml'), 'utf8')).toBe('storageRoot: /home/renku/Videos/Renku\n');
    await expect(fs.stat(copy.studioEvents)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
