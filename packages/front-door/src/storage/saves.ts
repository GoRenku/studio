import { latestSaveKey, requireSaveId, saveRecordKey, savePieceKey, savesPrefix, type AccountScope, type SavePiece } from './bucket-layout.js';
import { listAllObjects } from './bucket-listing.js';
import { releaseStorage, requireContentLength, reserveStorage } from './quota.js';
import { StorageApiError, invalidStorageRequest, storageObjectMissing } from './storage-errors.js';
import { objectResponse } from './stored-files.js';

/** One save of one project: its database copy and file list, kept under saves/<saveId>/. */
export interface SaveRecord {
  saveId: string;
  projectId: string;
  /** The project's folder name inside the person's Renku storage root. */
  projectFolder: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
}

export interface RecordSaveBody {
  expectedLatest: string | null;
  projectFolder: string;
  fileCount: number;
  totalBytes: number;
}

export async function putSavePiece(env: Env, scope: AccountScope, projectId: string, saveId: string, piece: SavePiece, request: Request): Promise<Response> {
  if (await env.RENKU_BUCKET.head(saveRecordKey(scope, projectId, saveId))) {
    throw new StorageApiError(409, 'FRONT_DOOR_SAVE_ALREADY_RECORDED', `Save ${saveId} is already recorded and cannot change.`);
  }
  const key = savePieceKey(scope, projectId, saveId, piece);
  const size = requireContentLength(request);
  const previous = await env.RENKU_BUCKET.head(key);
  await reserveStorage(env, scope, size);
  await env.RENKU_BUCKET.put(key, request.body);
  await releaseStorage(env, scope, previous?.size ?? 0);
  return Response.json({ stored: piece }, { status: 201 });
}

export async function getSavePiece(env: Env, scope: AccountScope, projectId: string, saveId: string, piece: SavePiece): Promise<Response> {
  const object = await env.RENKU_BUCKET.get(savePieceKey(scope, projectId, saveId, piece));
  if (!object) {
    throw storageObjectMissing(`The ${piece} of save ${saveId}`);
  }
  return objectResponse(object, false);
}

/**
 * Makes a fully uploaded save the project's latest, but only if `latest` is
 * still what the Saver last saw (compare-and-swap). Nothing changes on conflict.
 */
export async function recordSave(env: Env, scope: AccountScope, projectId: string, saveId: string, request: Request): Promise<Response> {
  const record = await recordSaveRecord(env, scope, projectId, saveId, readRecordSaveBody(await request.json()));
  return Response.json({ recorded: record }, { status: 201 });
}

/** Records a save whose pieces are already in storage, with the same compare-and-swap on `latest`. */
export async function recordSaveRecord(env: Env, scope: AccountScope, projectId: string, saveId: string, body: RecordSaveBody): Promise<SaveRecord> {
  for (const piece of ['database', 'file-list'] as const) {
    if (!(await env.RENKU_BUCKET.head(savePieceKey(scope, projectId, saveId, piece)))) {
      throw new StorageApiError(409, 'FRONT_DOOR_SAVE_INCOMPLETE', `Save ${saveId} has no ${piece} yet; upload every piece before recording it.`);
    }
  }
  const latestKey = latestSaveKey(scope, projectId);
  const latest = await env.RENKU_BUCKET.get(latestKey);
  const latestRecord = latest ? ((await latest.json()) as SaveRecord) : null;
  if ((latestRecord?.saveId ?? null) !== body.expectedLatest) {
    throw latestChanged(latestRecord);
  }
  const record: SaveRecord = { saveId, projectId, projectFolder: body.projectFolder, createdAt: new Date().toISOString(), fileCount: body.fileCount, totalBytes: body.totalBytes };
  const recordKey = saveRecordKey(scope, projectId, saveId);
  const written = await env.RENKU_BUCKET.put(recordKey, JSON.stringify(record), {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
    customMetadata: { record: JSON.stringify(record) },
  });
  if (!written) {
    throw new StorageApiError(409, 'FRONT_DOOR_SAVE_ALREADY_RECORDED', `Save ${saveId} is already recorded.`);
  }
  const swapped = await env.RENKU_BUCKET.put(latestKey, JSON.stringify(record), {
    onlyIf: latest ? { etagMatches: latest.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
  });
  if (!swapped) {
    await env.RENKU_BUCKET.delete(recordKey);
    const current = await env.RENKU_BUCKET.get(latestKey);
    throw latestChanged(current ? ((await current.json()) as SaveRecord) : null);
  }
  return record;
}

/** Points `latest` back at an earlier kept save (going back in history), with the same compare-and-swap. */
export async function restoreLatestTo(env: Env, scope: AccountScope, projectId: string, saveId: string, expectedLatest: string): Promise<SaveRecord> {
  const target = await env.RENKU_BUCKET.get(saveRecordKey(scope, projectId, requireSaveId(saveId)));
  if (!target) {
    throw storageObjectMissing(`Save ${saveId}`);
  }
  const record = (await target.json()) as SaveRecord;
  const latestKey = latestSaveKey(scope, projectId);
  const latest = await env.RENKU_BUCKET.get(latestKey);
  const latestRecord = latest ? ((await latest.json()) as SaveRecord) : null;
  if (!latest || latestRecord?.saveId !== expectedLatest) {
    throw latestChanged(latestRecord);
  }
  const swapped = await env.RENKU_BUCKET.put(latestKey, JSON.stringify(record), { onlyIf: { etagMatches: latest.etag }, httpMetadata: { contentType: 'application/json' } });
  if (!swapped) {
    throw latestChanged(null);
  }
  return record;
}

export async function readLatestSave(env: Env, scope: AccountScope, projectId: string): Promise<SaveRecord | null> {
  const latest = await env.RENKU_BUCKET.get(latestSaveKey(scope, projectId));
  return latest ? ((await latest.json()) as SaveRecord) : null;
}

/** Every kept save of a project, newest first. */
export async function listSaves(env: Env, scope: AccountScope, projectId: string): Promise<SaveRecord[]> {
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix: savesPrefix(scope, projectId), include: ['customMetadata'] });
  return objects
    .filter((object) => object.key.endsWith('/save.json') && object.customMetadata?.record)
    .map((object) => JSON.parse(object.customMetadata!.record!) as SaveRecord)
    .sort((left, right) => right.saveId.localeCompare(left.saveId));
}

function latestChanged(current: SaveRecord | null): StorageApiError {
  return new StorageApiError(
    409,
    'FRONT_DOOR_SAVE_LATEST_CHANGED',
    `The project's latest save changed to ${current?.saveId ?? 'none'} while this save was being made.`,
    'Restore the latest save before saving again.'
  );
}

export function readRecordSaveBody(value: unknown): RecordSaveBody {
  const body = value as Partial<RecordSaveBody> | null;
  const valid = body !== null && typeof body === 'object'
    && (body.expectedLatest === null || (typeof body.expectedLatest === 'string' && requireSaveId(body.expectedLatest) !== undefined))
    && typeof body.projectFolder === 'string' && body.projectFolder.length > 0 && !body.projectFolder.includes('/')
    && Number.isSafeInteger(body.fileCount) && Number.isSafeInteger(body.totalBytes);
  if (!valid) {
    throw invalidStorageRequest('Recording a save needs { expectedLatest, projectFolder, fileCount, totalBytes }.');
  }
  return body as RecordSaveBody;
}
