import { projectsPrefix, type AccountScope } from './bucket-layout.js';
import { listAllObjects } from './bucket-listing.js';
import { listSaves, readLatestSave, restoreLatestTo, type SaveRecord } from './saves.js';
import { storageObjectMissing } from './storage-errors.js';

export interface ProjectHistory {
  projectId: string;
  projectFolder: string;
  latestSaveId: string | null;
  saves: SaveRecord[];
}

export async function listAccountProjectIds(env: Env, scope: AccountScope): Promise<string[]> {
  const prefix = projectsPrefix(scope);
  const { delimitedPrefixes } = await listAllObjects(env.RENKU_BUCKET, { prefix, delimiter: '/' });
  return delimitedPrefixes.map((entry) => entry.slice(prefix.length).replace(/\/$/, ''));
}

/** Every project with saves, and its kept saves newest first. */
export async function listProjectSaves(env: Env, scope: AccountScope): Promise<ProjectHistory[]> {
  const histories: ProjectHistory[] = [];
  for (const projectId of await listAccountProjectIds(env, scope)) {
    const [latest, saves] = await Promise.all([readLatestSave(env, scope, projectId), listSaves(env, scope, projectId)]);
    if (saves.length > 0) {
      histories.push({ projectId, projectFolder: latest?.projectFolder ?? saves[0]!.projectFolder, latestSaveId: latest?.saveId ?? null, saves });
    }
  }
  return histories.sort((left, right) => left.projectFolder.localeCompare(right.projectFolder));
}

/** Makes a kept save current. The sandbox must be asleep; the save it made last stays in history. */
export async function goBackToSave(env: Env, scope: AccountScope, projectId: string, saveId: string): Promise<SaveRecord> {
  const latest = await readLatestSave(env, scope, projectId);
  if (!latest) {
    throw storageObjectMissing(`Project ${projectId}`);
  }
  return await restoreLatestTo(env, scope, projectId, saveId, latest.saveId);
}
