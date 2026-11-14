import { savePieceKey, type AccountScope } from './bucket-layout.js';
import { listAccountProjectIds } from './history.js';
import { readLatestSave } from './saves.js';
import { storageObjectMissing } from './storage-errors.js';

/** A project as its latest save holds it: its folder name, and the folders the person can download one by one. */
export interface SavedProjectFolders {
  projectId: string;
  projectFolder: string;
  folders: string[];
}

/** Every project with a save, by folder name, with the folders its latest save lists. */
export async function listSavedProjectFolders(env: Env, scope: AccountScope): Promise<SavedProjectFolders[]> {
  const projects: SavedProjectFolders[] = [];
  for (const projectId of await listAccountProjectIds(env, scope)) {
    const latest = await readLatestSave(env, scope, projectId);
    if (latest) {
      const paths = await readSavedFilePaths(env, scope, projectId, latest.saveId);
      projects.push({ projectId, projectFolder: latest.projectFolder, folders: foldersHoldingFiles(paths) });
    }
  }
  return projects.sort((left, right) => left.projectFolder.localeCompare(right.projectFolder));
}

/** The project-relative paths in a save's gzipped file list. */
async function readSavedFilePaths(env: Env, scope: AccountScope, projectId: string, saveId: string): Promise<string[]> {
  const object = await env.RENKU_BUCKET.get(savePieceKey(scope, projectId, saveId, 'file-list'));
  if (!object) {
    throw storageObjectMissing(`The file list of save ${saveId}`);
  }
  const list = (await new Response(object.body.pipeThrough(new DecompressionStream('gzip'))).json()) as { files?: { path?: unknown }[] };
  return (list.files ?? []).flatMap((file) => (typeof file.path === 'string' ? [file.path] : []));
}

/** Every folder that holds a file, at any depth, sorted. Hidden folders such as `.renku` are Renku's own and left out. */
function foldersHoldingFiles(paths: string[]): string[] {
  const folders = new Set<string>();
  for (const filePath of paths) {
    const segments = filePath.split('/').slice(0, -1);
    for (let depth = 1; depth <= segments.length && !segments[depth - 1]!.startsWith('.'); depth += 1) {
      folders.add(segments.slice(0, depth).join('/'));
    }
  }
  return [...folders].sort();
}
