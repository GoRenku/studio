import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { copyProjectDatabase } from './database-copy.js';
import { FileHashCache, TEMPORARY_FOLDER, scanProjectFiles, scanTemporaryFiles, type ScannedFile } from './file-scan.js';
import { runTransfers } from './parallel-transfers.js';
import { newSaveId, temporaryFileSignature, type ProjectSaveState, type SavedFileEntry, type SavedFileList } from './project-save-state.js';
import type { SaveRecord, StorageClient } from './storage-client.js';

const gzipAsync = promisify(gzip);
const MULTIPART_THRESHOLD_BYTES = 64 * 1024 ** 2;
const PART_BYTES = 32 * 1024 ** 2;
const UPLOADS_IN_FLIGHT = 4;

export interface ProjectSaveInput {
  client: StorageClient;
  hashCache: FileHashCache;
  projectFolder: string;
  folderName: string;
  state: ProjectSaveState;
}

/**
 * One save of one project. Stored files go up first, then the database copy
 * and file list; `latest` moves only when the record succeeds, so a cycle cut
 * short leaves the previous save in place. Returns null when nothing changed.
 */
export async function saveProject(input: ProjectSaveInput): Promise<SaveRecord | null> {
  const { client, state } = input;
  const entries = await describeFiles(input);
  const missing = uniqueByHash(entries.filter((entry) => !state.storedHashes.has(entry.hash)));
  await runTransfers(missing, UPLOADS_IN_FLIGHT, async (entry) => {
    if (!(await client.hasStoredFile(state.projectId, entry.hash))) {
      await uploadStoredFile(client, state.projectId, path.join(input.projectFolder, entry.path), entry);
    }
    state.storedHashes.add(entry.hash);
  });

  const database = await copyProjectDatabase(input.projectFolder);
  const fileList: SavedFileList = { version: 1, projectId: state.projectId, projectFolder: input.folderName, files: entries };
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
    fileCount: entries.length,
    totalBytes: entries.reduce((total, entry) => total + entry.size, 0),
  });
  state.latestSaveId = saveId;
  state.databaseDigest = database.digest;
  state.fileListDigest = fileListDigest;
  return record;
}

export interface TemporaryMirrorResult {
  uploaded: number;
  deleted: number;
  /** Over the single-request size the storage API accepts; left unsaved. */
  skipped: string[];
}

/** Brings the storage copy of tmp/ in line with the folder: changed files up, removed files deleted. */
export async function mirrorTemporaryFiles(input: Omit<ProjectSaveInput, 'hashCache' | 'folderName'>): Promise<TemporaryMirrorResult> {
  const { client, state } = input;
  const files = await scanTemporaryFiles(input.projectFolder);
  const present = new Set(files.map((file) => file.path));
  const skipped = files.filter((file) => file.size > MULTIPART_THRESHOLD_BYTES).map((file) => file.path);
  const changed = files.filter((file) => file.size <= MULTIPART_THRESHOLD_BYTES && state.temporaryFiles.get(file.path) !== temporaryFileSignature(file.size, file.modifiedMs));
  const removed = [...state.temporaryFiles.keys()].filter((relativePath) => !present.has(relativePath));
  await runTransfers(changed, UPLOADS_IN_FLIGHT, async (file) => {
    const body = await fs.readFile(path.join(input.projectFolder, TEMPORARY_FOLDER, file.path));
    await client.putTemporaryFile(state.projectId, file.path, body, new Date(Math.trunc(file.modifiedMs)).toISOString());
    state.temporaryFiles.set(file.path, temporaryFileSignature(file.size, file.modifiedMs));
  });
  await runTransfers(removed, UPLOADS_IN_FLIGHT, async (relativePath) => {
    await client.deleteTemporaryFile(state.projectId, relativePath);
    state.temporaryFiles.delete(relativePath);
  });
  return { uploaded: changed.length, deleted: removed.length, skipped };
}

async function describeFiles(input: ProjectSaveInput): Promise<SavedFileEntry[]> {
  const files: ScannedFile[] = await scanProjectFiles(input.projectFolder);
  const entries: SavedFileEntry[] = [];
  for (const file of files.sort((left, right) => left.path.localeCompare(right.path))) {
    entries.push({ path: file.path, hash: await input.hashCache.hashOf(input.projectFolder, file), size: file.size, modifiedMs: Math.trunc(file.modifiedMs) });
  }
  return entries;
}

function uniqueByHash(entries: SavedFileEntry[]): SavedFileEntry[] {
  return [...new Map(entries.map((entry) => [entry.hash, entry])).values()];
}

async function uploadStoredFile(client: StorageClient, projectId: string, absolutePath: string, entry: SavedFileEntry): Promise<void> {
  if (entry.size <= MULTIPART_THRESHOLD_BYTES) {
    await client.putStoredFile(projectId, entry.hash, await fs.readFile(absolutePath));
    return;
  }
  const uploadId = await client.createStoredFileUpload(projectId, entry.hash);
  if (!uploadId) {
    return;
  }
  const parts: { partNumber: number; etag: string }[] = [];
  const handle = await fs.open(absolutePath, 'r');
  try {
    for (let offset = 0, partNumber = 1; offset < entry.size; offset += PART_BYTES, partNumber += 1) {
      const buffer = Buffer.alloc(Math.min(PART_BYTES, entry.size - offset));
      await handle.read(buffer, 0, buffer.length, offset);
      parts.push(await client.putStoredFilePart(projectId, entry.hash, uploadId, partNumber, buffer));
    }
  } finally {
    await handle.close();
  }
  await client.completeStoredFileUpload(projectId, entry.hash, uploadId, parts);
}
