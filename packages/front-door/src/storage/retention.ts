import { accountPrefix, latestSaveKey, savePieceKey, saveRecordKey, storedFileHoldsPrefix, temporaryFilesPrefix, uploadPlacementsPrefix, uploadsPrefix, type AccountScope } from './bucket-layout.js';
import { listAllObjects } from './bucket-listing.js';
import { listAccountProjectIds } from './history.js';
import { releaseStorage } from './quota.js';
import { listSaves, type SaveRecord } from './saves.js';

const HOUR_MS = 3_600_000;
/** Every save is kept this long. */
export const KEEP_EVERY_SAVE_MS = 48 * HOUR_MS;
/** After that, the last save of each hour is kept this long. */
export const KEEP_HOURLY_SAVES_MS = 30 * 24 * HOUR_MS;
/** Temporary files and unclaimed uploads expire after this long unchanged. */
export const TEMPORARY_FILE_LIFETIME_MS = 7 * 24 * HOUR_MS;
/** A stored file no save lists yet may belong to a save still being made. */
const UNREFERENCED_GRACE_MS = 24 * HOUR_MS;

export interface RetentionReport {
  savesDeleted: number;
  storedFilesDeleted: number;
  temporaryFilesDeleted: number;
  uploadsDeleted: number;
}

/** Which saves to keep: every save for 48 hours, then each hour's last save for 30 days, and always `latest`. */
export function savesToKeep(saves: readonly SaveRecord[], latestSaveId: string | null, now: number): Set<string> {
  const keep = new Set<string>(latestSaveId ? [latestSaveId] : []);
  const hourly = new Map<string, SaveRecord>();
  for (const save of saves) {
    const age = now - Date.parse(save.createdAt);
    if (age <= KEEP_EVERY_SAVE_MS) {
      keep.add(save.saveId);
    } else if (age <= KEEP_HOURLY_SAVES_MS) {
      const hour = save.createdAt.slice(0, 13);
      const kept = hourly.get(hour);
      if (!kept || kept.saveId < save.saveId) {
        hourly.set(hour, save);
      }
    }
  }
  hourly.forEach((save) => keep.add(save.saveId));
  return keep;
}

/** One pass over one account; the hourly cron runs it for every account. */
export async function applyRetention(env: Env, scope: AccountScope, now = Date.now()): Promise<RetentionReport> {
  const report: RetentionReport = { savesDeleted: 0, storedFilesDeleted: 0, temporaryFilesDeleted: 0, uploadsDeleted: 0 };
  for (const projectId of await listAccountProjectIds(env, scope)) {
    await pruneProject(env, scope, projectId, now, report);
  }
  report.uploadsDeleted = await deleteOlderThan(env, scope, uploadsPrefix(scope), now - TEMPORARY_FILE_LIFETIME_MS);
  await deleteOlderThan(env, scope, uploadPlacementsPrefix(scope), now - TEMPORARY_FILE_LIFETIME_MS);
  return report;
}

export async function listAccountIds(env: Env): Promise<string[]> {
  const { delimitedPrefixes } = await listAllObjects(env.RENKU_BUCKET, { prefix: 'accounts/', delimiter: '/' });
  return delimitedPrefixes.map((entry) => entry.slice('accounts/'.length).replace(/\/$/, ''));
}

async function pruneProject(env: Env, scope: AccountScope, projectId: string, now: number, report: RetentionReport): Promise<void> {
  const latest = await env.RENKU_BUCKET.get(latestSaveKey(scope, projectId));
  const latestSaveId = latest ? ((await latest.json()) as SaveRecord).saveId : null;
  const saves = await listSaves(env, scope, projectId);
  const keep = savesToKeep(saves, latestSaveId, now);
  for (const save of saves.filter((candidate) => !keep.has(candidate.saveId))) {
    await deleteSave(env, scope, projectId, save.saveId);
    report.savesDeleted += 1;
  }
  report.storedFilesDeleted += await deleteUnreferencedStoredFiles(env, scope, projectId, [...keep], now);
  report.temporaryFilesDeleted += await deleteOlderThan(env, scope, temporaryFilesPrefix(scope, projectId), now - TEMPORARY_FILE_LIFETIME_MS);
}

async function deleteSave(env: Env, scope: AccountScope, projectId: string, saveId: string): Promise<void> {
  for (const key of [savePieceKey(scope, projectId, saveId, 'database'), savePieceKey(scope, projectId, saveId, 'file-list'), saveRecordKey(scope, projectId, saveId)]) {
    const object = await env.RENKU_BUCKET.head(key);
    if (object) {
      await env.RENKU_BUCKET.delete(key);
      await releaseStorage(env, scope, object.size);
    }
  }
}

/** Stored files no kept save lists, and old enough not to belong to a save in progress. */
async function deleteUnreferencedStoredFiles(env: Env, scope: AccountScope, projectId: string, keptSaveIds: string[], now: number): Promise<number> {
  const referenced = new Set<string>();
  for (const saveId of keptSaveIds) {
    const fileList = await env.RENKU_BUCKET.get(savePieceKey(scope, projectId, saveId, 'file-list'));
    if (!fileList) {
      continue;
    }
    const json = await new Response(fileList.body.pipeThrough(new DecompressionStream('gzip'))).text();
    for (const file of (JSON.parse(json) as { files: { hash: string }[] }).files) {
      referenced.add(file.hash);
    }
  }
  const held = await readStoredFileHolds(env, scope, projectId, now);
  const prefix = `${accountPrefix(scope)}projects/${projectId}/stored-files/`;
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix });
  let deleted = 0;
  for (const object of objects) {
    const hash = object.key.slice(prefix.length);
    if (!referenced.has(hash) && !held.has(hash) && now - object.uploaded.getTime() > UNREFERENCED_GRACE_MS) {
      await env.RENKU_BUCKET.delete(object.key);
      await releaseStorage(env, scope, object.size);
      deleted += 1;
    }
  }
  return deleted;
}

/** Stored files a link still holds; holds whose links have expired are removed. */
async function readStoredFileHolds(env: Env, scope: AccountScope, projectId: string, now: number): Promise<Set<string>> {
  const prefix = storedFileHoldsPrefix(scope, projectId);
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix, include: ['customMetadata'] });
  const held = new Set<string>();
  for (const object of objects) {
    if (Date.parse(object.customMetadata?.heldUntil ?? '') > now) {
      held.add(object.key.slice(prefix.length));
    } else {
      await env.RENKU_BUCKET.delete(object.key);
    }
  }
  return held;
}

async function deleteOlderThan(env: Env, scope: AccountScope, prefix: string, cutoff: number): Promise<number> {
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix, include: ['customMetadata'] });
  let deleted = 0;
  for (const object of objects) {
    const changedAt = Date.parse(object.customMetadata?.modifiedAt ?? '') || object.uploaded.getTime();
    if (changedAt < cutoff) {
      await env.RENKU_BUCKET.delete(object.key);
      await releaseStorage(env, scope, object.size);
      deleted += 1;
    }
  }
  return deleted;
}
