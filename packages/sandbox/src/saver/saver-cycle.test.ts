import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileHashCache } from './file-scan.js';
import { emptyProjectSaveState, type SavedFileList } from './project-save-state.js';
import { restoreProjects } from './restore.js';
import { mirrorTemporaryFiles, saveProject } from './save-cycle.js';
import { packAccountFolders, unpackAccountFolders } from './settings-archive.js';
import type { SaveRecord, StorageClient } from './storage-client.js';

/** In-memory stand-in for the front door's storage API, with the same compare-and-swap rule. */
class MemoryStorage {
  stored = new Map<string, Buffer>();
  pieces = new Map<string, Buffer>();
  latest = new Map<string, SaveRecord>();
  temporary = new Map<string, { body: Buffer; modifiedAt: string }>();
  failRecord = false;

  client(): StorageClient {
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
      openStoredFile: async (_projectId: string, hash: string) => new Response(this.stored.get(hash)).body!,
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
    } as unknown as StorageClient;
  }
}

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-saver-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function createProject(folder: string): Promise<void> {
  await fs.mkdir(path.join(folder, '.renku'), { recursive: true });
  const database = new Database(path.join(folder, '.renku', 'project.sqlite'));
  database.exec("create table project (id text primary key); insert into project values ('project_test')");
  database.close();
  await fs.mkdir(path.join(folder, 'cast'), { recursive: true });
  await fs.writeFile(path.join(folder, 'cast', 'ada.md'), 'Ada, a cartographer');
}

describe('save cycle', () => {
  it('records a save only after every piece is up, and skips unchanged projects', async () => {
    const storage = new MemoryStorage();
    const folder = path.join(root, 'film');
    await createProject(folder);
    const state = emptyProjectSaveState('project_test');
    const input = { client: storage.client(), hashCache: new FileHashCache(), projectFolder: folder, folderName: 'film', state };

    const first = await saveProject(input);
    expect(first?.fileCount).toBe(1);
    expect(storage.stored.has(createHash('sha256').update('Ada, a cartographer').digest('hex'))).toBe(true);
    expect(await saveProject(input)).toBeNull();

    await fs.writeFile(path.join(folder, 'cast', 'ada.md'), 'Ada, a cartographer of rivers');
    storage.failRecord = true;
    await expect(saveProject(input)).rejects.toThrow('connection lost');
    expect(state.latestSaveId).toBe(first!.saveId);
    expect(storage.latest.get('project_test')!.saveId).toBe(first!.saveId);

    storage.failRecord = false;
    const second = await saveProject(input);
    expect(second!.saveId).not.toBe(first!.saveId);
    const fileList = JSON.parse(gunzipSync(storage.pieces.get(`project_test/${second!.saveId}/file-list`)!).toString()) as SavedFileList;
    expect(fileList.files.map((file) => file.path)).toEqual(['cast/ada.md']);
  });

  it('mirrors temporary files, deletes removed ones and skips files too large for one request', async () => {
    const storage = new MemoryStorage();
    const folder = path.join(root, 'film');
    await fs.mkdir(path.join(folder, 'tmp', 'scratch'), { recursive: true });
    await fs.writeFile(path.join(folder, 'tmp', 'scratch', 'a.txt'), 'a');
    await fs.writeFile(path.join(folder, 'tmp', 'scratch', 'b.txt'), 'b');
    const huge = await fs.open(path.join(folder, 'tmp', 'model.bin'), 'w');
    await huge.truncate(65 * 1024 ** 2);
    await huge.close();
    const state = emptyProjectSaveState('project_test');
    const first = await mirrorTemporaryFiles({ client: storage.client(), projectFolder: folder, state });
    expect(first).toMatchObject({ uploaded: 2, deleted: 0, skipped: ['model.bin'] });
    await fs.rm(path.join(folder, 'tmp', 'scratch', 'b.txt'));
    expect(await mirrorTemporaryFiles({ client: storage.client(), projectFolder: folder, state })).toMatchObject({ uploaded: 0, deleted: 1 });
    expect([...storage.temporary.keys()]).toEqual(['scratch/a.txt']);
  });
});

describe('restore', () => {
  it('restores the latest save and refuses a stored file that does not match its fingerprint', async () => {
    const storage = new MemoryStorage();
    const folder = path.join(root, 'film');
    await createProject(folder);
    const saved = await saveProject({ client: storage.client(), hashCache: new FileHashCache(), projectFolder: folder, folderName: 'film', state: emptyProjectSaveState('project_test') });

    const restoredRoot = path.join(root, 'restored');
    const states = await restoreProjects(storage.client(), restoredRoot, new FileHashCache());
    expect(await fs.readFile(path.join(restoredRoot, 'film', 'cast', 'ada.md'), 'utf8')).toBe('Ada, a cartographer');
    expect(states.get('film')!.latestSaveId).toBe(saved!.saveId);

    const hash = createHash('sha256').update('Ada, a cartographer').digest('hex');
    storage.stored.set(hash, Buffer.from('tampered'));
    await expect(restoreProjects(storage.client(), path.join(root, 'again'), new FileHashCache())).rejects.toMatchObject({ code: 'SANDBOX_RESTORE_HASH_MISMATCH' });
  });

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

describe('restore transfers', () => {
  it('retries a cut-short transfer instead of calling the save damaged', async () => {
    const storage = new MemoryStorage();
    const folder = path.join(root, 'film');
    await createProject(folder);
    await saveProject({ client: storage.client(), hashCache: new FileHashCache(), projectFolder: folder, folderName: 'film', state: emptyProjectSaveState('project_test') });
    const client = storage.client();
    const open = client.openStoredFile.bind(client);
    let calls = 0;
    client.openStoredFile = async (projectId: string, hash: string) => {
      calls += 1;
      return calls === 1 ? new Response('Ada, a cart').body! : await open(projectId, hash);
    };
    await restoreProjects(client, path.join(root, 'restored'), new FileHashCache());
    expect(await fs.readFile(path.join(root, 'restored', 'film', 'cast', 'ada.md'), 'utf8')).toBe('Ada, a cartographer');
    expect(calls).toBe(2);
  });
});
