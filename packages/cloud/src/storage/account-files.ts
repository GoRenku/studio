import { projectsPrefix, settingsArchiveKey, type AccountScope } from './bucket-layout.js';
import { listAllObjects } from './bucket-listing.js';
import { releaseStorage, requireContentLength, reserveStorage } from './quota.js';
import { readLatestSave, type SaveRecord } from './saves.js';
import { storageObjectMissing } from './storage-errors.js';
import { objectResponse } from './stored-files.js';

/** The account's Renku settings folder, saved as one archive. */
export async function putSettingsArchive(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const key = settingsArchiveKey(scope);
  const size = requireContentLength(request);
  const previous = await env.RENKU_BUCKET.head(key);
  await reserveStorage(env, scope, size);
  await env.RENKU_BUCKET.put(key, request.body);
  await releaseStorage(env, scope, previous?.size ?? 0);
  return Response.json({ stored: 'settings' }, { status: 201 });
}

export async function getSettingsArchive(env: Env, scope: AccountScope): Promise<Response> {
  const object = await env.RENKU_BUCKET.get(settingsArchiveKey(scope));
  if (!object) {
    throw storageObjectMissing('The settings archive');
  }
  return objectResponse(object, false);
}

/** The account's projects with their latest saves; what the sandbox restores at start. */
export async function listProjects(env: Env, scope: AccountScope): Promise<Response> {
  return Response.json({ projects: await readAccountProjects(env, scope) });
}

export async function readAccountProjects(env: Env, scope: AccountScope): Promise<Array<{ projectId: string; latest: SaveRecord | null }>> {
  const prefix = projectsPrefix(scope);
  const { delimitedPrefixes } = await listAllObjects(env.RENKU_BUCKET, { prefix, delimiter: '/' });
  const projectIds = delimitedPrefixes.map((entry) => entry.slice(prefix.length).replace(/\/$/, ''));
  return await Promise.all(projectIds.map(async (projectId) => ({ projectId, latest: await readLatestSave(env, scope, projectId) })));
}
