import { createHash } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { writeProjectDatabase, type CloudStorageClient, type SavedFileList } from '@gorenku/studio-core/server/cloud-saves';
import type { PinnedProject, SavedViewPin } from '../project-folders/saved-view-pin.js';
import { emptySandboxProjectState, type SandboxProjectState } from './sandbox-project-state.js';
import { unpackAccountFolders, type AccountFolders } from './settings-archive.js';

const gunzipAsync = promisify(gunzip);

/** Puts the saved settings and panel state folders back; false when this account has never saved them. */
export async function restoreAccountFolders(client: CloudStorageClient, folders: AccountFolders): Promise<boolean> {
  const archive = await client.getSettings();
  if (!archive) {
    return false;
  }
  await unpackAccountFolders(folders, archive);
  return true;
}

/**
 * Restores each pinned project of the account: its database into the project
 * folder and its file list into the Saver's state. Project and temporary files
 * are not copied; the saved view shows them and reads them on first use.
 * Returns the Saver state per project folder.
 */
export async function restoreProjects(client: CloudStorageClient, storageRoot: string, pin: SavedViewPin): Promise<Map<string, SandboxProjectState>> {
  const restored = new Map<string, SandboxProjectState>();
  for (const project of pin.projects.filter((candidate) => candidate.source === 'account')) {
    restored.set(project.projectFolder, await restoreSavedProject(client, storageRoot, project));
  }
  return restored;
}

/** One project's database and file list from a save, as the state the Saver continues from. */
export async function restoreSavedProject(client: CloudStorageClient, storageRoot: string, project: Pick<PinnedProject, 'projectFolder' | 'projectId' | 'saveId'>): Promise<SandboxProjectState> {
  const folder = path.join(storageRoot, project.projectFolder);
  const databaseDigest = await writeProjectDatabase(folder, await client.getSavePiece(project.projectId, project.saveId, 'database'));
  const fileListJson = (await gunzipAsync(await client.getSavePiece(project.projectId, project.saveId, 'file-list'))).toString('utf8');
  const fileList = JSON.parse(fileListJson) as SavedFileList;
  return {
    ...emptySandboxProjectState(project.projectId),
    latestSaveId: project.saveId,
    databaseDigest,
    fileListDigest: createHash('sha256').update(fileListJson).digest('hex'),
    storedHashes: new Set(fileList.files.map((entry) => entry.hash)),
    savedFiles: fileList.files,
  };
}
