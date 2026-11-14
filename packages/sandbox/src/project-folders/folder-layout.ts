import path from 'node:path';
import { resolveRecommendedRenkuStorageRoot } from '@gorenku/studio-core/server';

/** The user every Renku process runs as; the sandbox process starts as root only to mount. */
export interface SandboxUser {
  name: string;
  uid: number;
  gid: number;
  home: string;
}

export const SANDBOX_USER: SandboxUser = { name: 'renku', uid: 1000, gid: 1000, home: '/home/renku' };

/**
 * Where the project folders are put together. Renku works in `storageRoot`,
 * which stacks `changes` (files created or changed since the wake) on top of
 * `savedView` (the pinned saves, read from storage on demand). `work` belongs
 * to the stacking program and must sit on the same disk as `changes`.
 */
export interface ProjectFolderLayout {
  storageRoot: string;
  savedView: string;
  changes: string;
  work: string;
  cache: string;
  credentialsFile: string;
}

export function sandboxProjectFolderLayout(user: SandboxUser = SANDBOX_USER): ProjectFolderLayout {
  const changesRoot = path.join(user.home, '.renku-changes');
  return {
    storageRoot: resolveRecommendedRenkuStorageRoot({ homeDir: user.home }),
    savedView: '/mnt/renku-saved',
    changes: path.join(changesRoot, 'upper'),
    work: path.join(changesRoot, 'work'),
    cache: path.join(user.home, '.cache', 'renku-saved'),
    credentialsFile: '/etc/renku-saved.passwd',
  };
}
