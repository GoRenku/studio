import { readAccountProjects } from '../storage/account-files.js';
import { requireProjectId, requireSaveId, saveRecordKey, savePieceKey, storedFileKey, type AccountScope, type SavePiece } from '../storage/bucket-layout.js';
import { releaseStorage, reserveStorage } from '../storage/quota.js';
import { recordSaveRecord, type SaveRecord } from '../storage/saves.js';
import { StorageApiError, invalidStorageRequest } from '../storage/storage-errors.js';
import { SAMPLE_LIBRARY_SCOPE } from './sample-library.js';

const COPIES_IN_FLIGHT = 8;

interface SavedFileListEntry {
  hash: string;
  size: number;
}

/**
 * POST /sample-film/placements `{ projectId, saveId }`: puts the sample film
 * release the sandbox shows into the account, copying its stored files and
 * save pieces inside storage, then records it as the account's project. No
 * byte passes through the sandbox. Refused when the account already has a
 * project in the sample's folder.
 */
export async function placeSampleFilm(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const { projectId, saveId } = readPlacementRequest(await request.json().catch(() => null));
  const releaseObject = await env.RENKU_BUCKET.get(saveRecordKey(SAMPLE_LIBRARY_SCOPE, projectId, saveId));
  if (!releaseObject) {
    throw new StorageApiError(404, 'FRONT_DOOR_SAMPLE_LIBRARY_MISSING', `Sample film release ${saveId} is not published.`, 'Publish the sample film with the operator script, then try again.');
  }
  const release = (await releaseObject.json()) as SaveRecord;
  const existing = (await readAccountProjects(env, scope)).find(({ projectId: candidate, latest }) => candidate === projectId || latest?.projectFolder === release.projectFolder);
  if (existing) {
    throw new StorageApiError(409, 'FRONT_DOOR_SAMPLE_FILM_EXISTS', `This account already has a project in ${release.projectFolder}.`, 'Open that project instead.');
  }
  const files = await readLibraryFileList(env, projectId, saveId);
  await copyStoredFiles(env, scope, projectId, files);
  for (const piece of ['database', 'file-list'] as const) {
    await copyObject(env, scope, savePieceKey(SAMPLE_LIBRARY_SCOPE, projectId, saveId, piece), savePieceKey(scope, projectId, saveId, piece), pieceName(piece));
  }
  const placed = await recordSaveRecord(env, scope, projectId, saveId, {
    expectedLatest: null,
    projectFolder: release.projectFolder,
    fileCount: release.fileCount,
    totalBytes: release.totalBytes,
  });
  return Response.json({ placed }, { status: 201 });
}

function readPlacementRequest(value: unknown): { projectId: string; saveId: string } {
  const body = value as { projectId?: unknown; saveId?: unknown } | null;
  if (typeof body?.projectId !== 'string' || typeof body.saveId !== 'string') {
    throw invalidStorageRequest('Send { projectId, saveId } naming the sample film release the sandbox shows.');
  }
  return { projectId: requireProjectId(body.projectId), saveId: requireSaveId(body.saveId) };
}

async function readLibraryFileList(env: Env, projectId: string, saveId: string): Promise<SavedFileListEntry[]> {
  const object = await env.RENKU_BUCKET.get(savePieceKey(SAMPLE_LIBRARY_SCOPE, projectId, saveId, 'file-list'));
  if (!object) {
    throw new StorageApiError(404, 'FRONT_DOOR_SAMPLE_LIBRARY_MISSING', `Sample film release ${saveId} has no file list.`, 'Publish the sample film again with the operator script.');
  }
  return ((await new Response(object.body.pipeThrough(new DecompressionStream('gzip'))).json()) as { files: SavedFileListEntry[] }).files;
}

async function copyStoredFiles(env: Env, scope: AccountScope, projectId: string, files: SavedFileListEntry[]): Promise<void> {
  const hashes = [...new Set(files.map((file) => file.hash))];
  let next = 0;
  const worker = async () => {
    while (next < hashes.length) {
      const hash = hashes[next++]!;
      await copyObject(env, scope, storedFileKey(SAMPLE_LIBRARY_SCOPE, projectId, hash), storedFileKey(scope, projectId, hash), `Stored file ${hash}`, hash);
    }
  };
  await Promise.all(Array.from({ length: Math.min(COPIES_IN_FLIGHT, hashes.length) }, worker));
}

/** Copies one object inside storage, counting it against the account; an existing stored file is kept. */
async function copyObject(env: Env, scope: AccountScope, from: string, to: string, what: string, sha256?: string): Promise<void> {
  if (sha256 && (await env.RENKU_BUCKET.head(to))) {
    return;
  }
  const source = await env.RENKU_BUCKET.get(from);
  if (!source) {
    throw new StorageApiError(404, 'FRONT_DOOR_SAMPLE_LIBRARY_MISSING', `${what} of the sample film is missing from the sample library.`, 'Publish the sample film again with the operator script.');
  }
  await reserveStorage(env, scope, source.size);
  try {
    await env.RENKU_BUCKET.put(to, source.body, sha256 ? { sha256 } : {});
  } catch (error) {
    await releaseStorage(env, scope, source.size);
    throw error;
  }
}

function pieceName(piece: SavePiece): string {
  return piece === 'database' ? 'The database' : 'The file list';
}
