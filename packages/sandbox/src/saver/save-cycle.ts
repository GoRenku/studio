import fs from 'node:fs/promises';
import path from 'node:path';
import {
  MULTIPART_THRESHOLD_BYTES,
  TEMPORARY_FOLDER,
  isProjectFilePath,
  runTransfers,
  writeProjectSave,
  type CloudStorageClient,
  type FileHashCache,
  type SaveRecord,
  type SavedFileEntry,
  type ScannedFile,
} from '@gorenku/studio-core/server/cloud-saves';
import { isHiddenByChanges, type LayerChanges } from '../project-folders/layer-changes.js';
import { temporaryFileSignature, type SandboxProjectState } from './sandbox-project-state.js';

const UPLOADS_IN_FLIGHT = 4;
const TEMPORARY_PREFIX = `${TEMPORARY_FOLDER}/`;

export interface ProjectSaveCycleInput {
  client: CloudStorageClient;
  hashCache: FileHashCache;
  /** The project folder Renku works in. */
  projectFolder: string;
  /** The project's own folder in the change layer, where its changed files are read. */
  projectChanges: string;
  /** The project's own folder in the saved view, read-only. */
  projectSavedView: string;
  folderName: string;
  changes: LayerChanges;
  state: SandboxProjectState;
}

/**
 * One save of one project: the saved files of this wake, minus what the
 * change layer deleted or replaced, plus every file it created or changed.
 * Only the changed files are read. Null when nothing changed.
 */
export async function saveProject(input: ProjectSaveCycleInput): Promise<SaveRecord | null> {
  const changedFiles = input.changes.files.filter((file) => isProjectFilePath(file.path));
  const changedPaths = new Set(changedFiles.map((file) => file.path));
  const kept = input.state.savedFiles.filter((entry) => !changedPaths.has(entry.path) && !isHiddenByChanges(entry.path, input.changes));
  const changed: SavedFileEntry[] = [];
  for (const file of changedFiles) {
    changed.push({ path: file.path, hash: await input.hashCache.hashOf(input.projectChanges, file), size: file.size, modifiedMs: Math.trunc(file.modifiedMs) });
  }
  const entries = [...kept, ...changed].sort((left, right) => left.path.localeCompare(right.path));
  return await writeProjectSave({ client: input.client, projectFolder: input.projectFolder, filesFolder: input.projectChanges, folderName: input.folderName, entries, state: input.state });
}

export interface TemporaryMirrorResult {
  uploaded: number;
  deleted: number;
  /** Over the single-request size the storage API accepts; left unsaved. */
  skipped: string[];
}

/**
 * Brings the storage copy of tmp/ in line with the change layer: files changed
 * this wake go up; files deleted this wake, from the saved view or after being
 * put up earlier this wake, are deleted.
 */
export async function mirrorTemporaryFiles(input: Pick<ProjectSaveCycleInput, 'client' | 'projectChanges' | 'projectSavedView' | 'changes' | 'state'>): Promise<TemporaryMirrorResult> {
  const { client, state } = input;
  const files = temporaryOnly(input.changes.files);
  const present = new Set(files.map((file) => file.path));
  const skipped = files.filter((file) => file.size > MULTIPART_THRESHOLD_BYTES).map((file) => file.path);
  const changed = files.filter((file) => file.size <= MULTIPART_THRESHOLD_BYTES && state.temporaryFiles.get(file.path) !== temporaryFileSignature(file.size, file.modifiedMs));
  const removed = new Set([...state.temporaryFiles.keys()].filter((relativePath) => !present.has(relativePath)));
  for (const relativePath of await hiddenSavedTemporaryFiles(input)) {
    if (!present.has(relativePath) && !state.deletedTemporaryFiles.has(relativePath)) {
      removed.add(relativePath);
    }
  }
  await runTransfers(changed, UPLOADS_IN_FLIGHT, async (file) => {
    const body = await fs.readFile(path.join(input.projectChanges, TEMPORARY_FOLDER, file.path));
    await client.putTemporaryFile(state.projectId, file.path, body, new Date(Math.trunc(file.modifiedMs)).toISOString());
    state.temporaryFiles.set(file.path, temporaryFileSignature(file.size, file.modifiedMs));
    state.deletedTemporaryFiles.delete(file.path);
  });
  await runTransfers([...removed], UPLOADS_IN_FLIGHT, async (relativePath) => {
    await client.deleteTemporaryFile(state.projectId, relativePath);
    state.temporaryFiles.delete(relativePath);
    state.deletedTemporaryFiles.add(relativePath);
  });
  return { uploaded: changed.length, deleted: removed.size, skipped };
}

/** Temporary files of the saved view that the change layer deleted or replaced, relative to tmp/. */
async function hiddenSavedTemporaryFiles(input: Pick<ProjectSaveCycleInput, 'projectSavedView' | 'changes'>): Promise<string[]> {
  const hidden: string[] = [];
  for (const removed of input.changes.removed.filter((candidate) => candidate === TEMPORARY_FOLDER || candidate.startsWith(TEMPORARY_PREFIX))) {
    // A removed path may be a folder; the saved view lists what was under it without reading any file.
    hidden.push(...(await listSavedTemporaryFiles(input.projectSavedView, removed)));
  }
  for (const folder of input.changes.replacedFolders.filter((candidate) => candidate === TEMPORARY_FOLDER || candidate.startsWith(TEMPORARY_PREFIX))) {
    hidden.push(...(await listSavedTemporaryFiles(input.projectSavedView, folder)));
  }
  return hidden;
}

/** The saved view's files at or under a project-relative path inside tmp/, relative to tmp/. */
async function listSavedTemporaryFiles(projectSavedView: string, relativePath: string): Promise<string[]> {
  const target = path.join(projectSavedView, relativePath);
  const stats = await fs.stat(target).catch(() => null);
  if (!stats) {
    return [];
  }
  const relativeToTemporary = (projectRelative: string) => projectRelative.slice(TEMPORARY_PREFIX.length);
  if (!stats.isDirectory()) {
    return [relativeToTemporary(relativePath)];
  }
  const entries = await fs.readdir(target, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relativeToTemporary(path.posix.join(relativePath, path.relative(target, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))));
}

function temporaryOnly(files: ScannedFile[]): ScannedFile[] {
  return files.filter((file) => file.path.startsWith(TEMPORARY_PREFIX)).map((file) => ({ ...file, path: file.path.slice(TEMPORARY_PREFIX.length) }));
}
