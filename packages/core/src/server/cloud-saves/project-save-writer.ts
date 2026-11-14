import { createHash } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { CloudStorageClient, SaveRecord } from './cloud-storage-client.js';
import { copyProjectDatabase } from './database-copy.js';
import { runTransfers } from './parallel-transfers.js';
import { newSaveId, type ProjectSaveState, type SavedFileEntry, type SavedFileList } from './saved-file-list.js';
import { uploadStoredFile } from './stored-file-upload.js';

const gzipAsync = promisify(gzip);
const UPLOADS_IN_FLIGHT = 4;

export interface ProjectSaveInput {
  client: CloudStorageClient;
  /** The project folder; its database is copied from here. */
  projectFolder: string;
  /** Where the bytes of files storage lacks are read, by each entry's path: the project folder itself, or the sandbox's change layer. */
  filesFolder: string;
  folderName: string;
  /** The save's file list, sorted by path. */
  entries: SavedFileEntry[];
  state: ProjectSaveState;
  /** Called after each stored file is in storage, with the bytes sent so far. */
  onStoredFile?: (progress: { files: number; bytes: number }) => void;
}

/**
 * Writes one save of one project. Stored files go up first, then the database
 * copy and file list; `latest` moves only when the record succeeds, so a save
 * cut short leaves the previous one in place. Returns null when nothing changed.
 */
export async function writeProjectSave(input: ProjectSaveInput): Promise<SaveRecord | null> {
  const { client, state } = input;
  const missing = uniqueByHash(input.entries.filter((entry) => !state.storedHashes.has(entry.hash)));
  const progress = { files: 0, bytes: 0 };
  await runTransfers(missing, UPLOADS_IN_FLIGHT, async (entry) => {
    await uploadStoredFile(client, state.projectId, path.join(input.filesFolder, entry.path), entry);
    state.storedHashes.add(entry.hash);
    progress.files += 1;
    progress.bytes += entry.size;
    input.onStoredFile?.({ ...progress });
  });

  const database = await copyProjectDatabase(input.projectFolder);
  const fileList: SavedFileList = { version: 1, projectId: state.projectId, projectFolder: input.folderName, files: input.entries };
  const fileListJson = JSON.stringify(fileList);
  const fileListDigest = createHash('sha256').update(fileListJson).digest('hex');
  if (database.digest === state.databaseDigest && fileListDigest === state.fileListDigest) {
    return null;
  }

  const saveId = newSaveId();
  await client.putSavePiece(state.projectId, saveId, 'database', database.gzipped);
  await client.putSavePiece(state.projectId, saveId, 'file-list', await gzipAsync(fileListJson));
  const record = await client.recordSave(state.projectId, saveId, {
    expectedLatest: state.latestSaveId,
    projectFolder: input.folderName,
    fileCount: input.entries.length,
    totalBytes: input.entries.reduce((total, entry) => total + entry.size, 0),
  });
  state.latestSaveId = saveId;
  state.databaseDigest = database.digest;
  state.fileListDigest = fileListDigest;
  return record;
}

function uniqueByHash(entries: SavedFileEntry[]): SavedFileEntry[] {
  return [...new Map(entries.map((entry) => [entry.hash, entry])).values()];
}
