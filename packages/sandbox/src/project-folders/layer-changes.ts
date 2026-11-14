import fs from 'node:fs/promises';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ScannedFile } from '@gorenku/studio-core/server/cloud-saves';

/** How fuse-overlayfs records, in the change layer, that a saved file or folder is gone. */
const WHITEOUT_PREFIX = '.wh.';
/** How it records that a folder hides everything the saved view had in it. */
const OPAQUE_MARKER = '.wh..wh..opq';

/** One project's change layer, with paths relative to the project folder. */
export interface LayerChanges {
  /** Files created or changed since the wake. */
  files: ScannedFile[];
  /** Saved files or folders deleted or moved away; a folder hides everything under it. */
  removed: string[];
  /** Folders that hide all the saved view had in them (deleted and made again, or new). */
  replacedFolders: string[];
}

export async function readLayerChanges(projectChanges: string): Promise<LayerChanges> {
  const changes: LayerChanges = { files: [], removed: [], replacedFolders: [] };
  await walk(projectChanges, '', changes);
  return changes;
}

/** Whether a saved path is still visible: not deleted, not under a deleted or replaced folder. */
export function isHiddenByChanges(savedPath: string, changes: Pick<LayerChanges, 'removed' | 'replacedFolders'>): boolean {
  return changes.removed.some((removed) => savedPath === removed || savedPath.startsWith(`${removed}/`))
    || changes.replacedFolders.some((folder) => folder === '' || savedPath.startsWith(`${folder}/`));
}

async function walk(root: string, relative: string, changes: LayerChanges): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return;
    }
    throw unreadable(path.join(root, relative), error instanceof Error ? error.message : String(error));
  }
  for (const entry of entries) {
    const childPath = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.name === OPAQUE_MARKER) {
      changes.replacedFolders.push(relative);
    } else if (entry.name.startsWith(WHITEOUT_PREFIX)) {
      changes.removed.push(relative ? `${relative}/${entry.name.slice(WHITEOUT_PREFIX.length)}` : entry.name.slice(WHITEOUT_PREFIX.length));
    } else if (entry.isDirectory()) {
      await walk(root, childPath, changes);
    } else if (entry.isFile()) {
      const stats = await fs.stat(path.join(root, childPath));
      changes.files.push({ path: childPath, size: stats.size, modifiedMs: stats.mtimeMs });
    } else if (!entry.isSymbolicLink()) {
      throw unreadable(path.join(root, childPath), 'it is neither a file, a folder nor a fuse-overlayfs marker');
    }
  }
}

function unreadable(where: string, detail: string): StructuredError {
  return new StructuredError({
    code: 'SANDBOX_CHANGE_LAYER_UNREADABLE',
    message: `The Saver could not read the change layer at ${where}: ${detail}`,
    suggestion: 'Saving retries on the next cycle; if it keeps failing, the sandbox needs a restart.',
  });
}
