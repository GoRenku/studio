import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { writeProjectDatabase } from './database-copy.js';
import { FileHashCache, TEMPORARY_FOLDER } from './file-scan.js';
import { runTransfers } from './parallel-transfers.js';
import { temporaryFileSignature, type ProjectSaveState, type SavedFileList } from './project-save-state.js';
import type { StorageClient } from './storage-client.js';
import { unpackAccountFolders, type AccountFolders } from './settings-archive.js';

const gunzipAsync = promisify(gunzip);
const DOWNLOADS_IN_FLIGHT = 8;
/** A transfer can be cut short; a file counts as damaged only after this many tries. */
const DOWNLOAD_ATTEMPTS = 3;

/** Puts the saved settings and panel state folders back; false when this account has never saved them. */
export async function restoreAccountFolders(client: StorageClient, folders: AccountFolders): Promise<boolean> {
  const archive = await client.getSettings();
  if (!archive) {
    return false;
  }
  await unpackAccountFolders(folders, archive);
  return true;
}

/**
 * Restores every project's latest save into the storage root, checking each
 * stored file's SHA-256 as it arrives. Returns the Saver state per project folder.
 */
export async function restoreProjects(client: StorageClient, storageRoot: string, hashCache: FileHashCache): Promise<Map<string, ProjectSaveState>> {
  const restored = new Map<string, ProjectSaveState>();
  for (const project of await client.listProjects()) {
    if (!project.latest) {
      continue;
    }
    const { saveId, projectFolder } = project.latest;
    const folder = path.join(storageRoot, projectFolder);
    const databaseDigest = await writeProjectDatabase(folder, await client.getSavePiece(project.projectId, saveId, 'database'));
    const fileListJson = (await gunzipAsync(await client.getSavePiece(project.projectId, saveId, 'file-list'))).toString('utf8');
    const fileList = JSON.parse(fileListJson) as SavedFileList;
    await runTransfers(fileList.files, DOWNLOADS_IN_FLIGHT, async (entry) => {
      const target = path.join(folder, entry.path);
      await downloadChecked(() => client.openStoredFile(project.projectId, entry.hash), target, entry.hash, saveId);
      await fs.utimes(target, new Date(entry.modifiedMs), new Date(entry.modifiedMs));
      hashCache.remember({ path: entry.path, size: entry.size, modifiedMs: entry.modifiedMs }, entry.hash);
    });
    restored.set(projectFolder, {
      projectId: project.projectId,
      latestSaveId: saveId,
      databaseDigest,
      fileListDigest: createHash('sha256').update(fileListJson).digest('hex'),
      storedHashes: new Set(fileList.files.map((entry) => entry.hash)),
      temporaryFiles: await restoreTemporaryFiles(client, project.projectId, folder),
    });
  }
  return restored;
}

async function restoreTemporaryFiles(client: StorageClient, projectId: string, folder: string): Promise<Map<string, string>> {
  const mirrored = new Map<string, string>();
  const entries = await client.listTemporaryFiles(projectId);
  await runTransfers(entries, DOWNLOADS_IN_FLIGHT, async (entry) => {
    const target = path.join(folder, TEMPORARY_FOLDER, entry.path);
    await withRetries(async () => download(await client.openTemporaryFile(projectId, entry.path), target));
    await fs.rename(`${target}.restoring`, target);
    const modified = new Date(entry.modifiedAt);
    await fs.utimes(target, modified, modified);
    mirrored.set(entry.path, temporaryFileSignature(entry.size, modified.getTime()));
  });
  return mirrored;
}

/** Downloads a stored file and checks its SHA-256, retrying cut-short or failed transfers. */
async function downloadChecked(open: () => Promise<ReadableStream<Uint8Array>>, target: string, expectedHash: string, saveId: string): Promise<void> {
  let actual = '';
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
    actual = await withRetries(async () => download(await open(), target));
    if (actual === expectedHash) {
      await fs.rename(`${target}.restoring`, target);
      return;
    }
    await fs.rm(`${target}.restoring`, { force: true });
  }
  throw new StructuredError({
    code: 'SANDBOX_RESTORE_HASH_MISMATCH',
    message: `The stored file for ${path.basename(target)} in save ${saveId} does not match its fingerprint after ${DOWNLOAD_ATTEMPTS} tries.`,
    suggestion: 'Open Renku Cloud history and go back to an earlier save.',
  });
}

async function withRetries<T>(operation: () => Promise<T>): Promise<T> {
  let failure: unknown;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** Writes a download to `<target>.restoring` and returns its SHA-256; the caller moves it into place. */
async function download(body: ReadableStream<Uint8Array>, target: string): Promise<string> {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const staging = `${target}.restoring`;
  const hash = createHash('sha256');
  await pipeline(
    Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>),
    new Transform({ transform(chunk: Buffer, _encoding, done) { hash.update(chunk); done(null, chunk); } }),
    createWriteStream(staging)
  );
  return hash.digest('hex');
}
