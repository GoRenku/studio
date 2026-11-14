import type { ProjectFolderLayout, SandboxUser } from './folder-layout.js';

/** The front door intercepts this host for the account's own sandbox and answers with the pinned saves. */
export const FILE_VIEW_ORIGIN = 'http://files.renku.internal';
export const FILE_VIEW_BUCKET = 'project-files';

/** `s3fs` needs a key pair; the front door never reads it, and the sandbox holds no storage keys. */
export const PLACEHOLDER_CREDENTIALS = 'renku-sandbox:renku-sandbox';

/** Keep this much of the sandbox disk free; when it is fuller, files are read without being cached. */
const DISK_FREE_MB = 1024;

/**
 * `s3fs` for the saved view, read-only. The view never changes while the
 * sandbox is awake, so what `s3fs` learns, files and missing names alike, can
 * be cached for the whole session.
 */
export function savedViewArguments(layout: ProjectFolderLayout, user: SandboxUser): string[] {
  const options = [
    'ro',
    'allow_other',
    `uid=${user.uid}`,
    `gid=${user.gid}`,
    'umask=0022',
    `url=${FILE_VIEW_ORIGIN}`,
    'use_path_request_style',
    'listobjectsv2',
    `passwd_file=${layout.credentialsFile}`,
    `use_cache=${layout.cache}`,
    `ensure_diskfree=${DISK_FREE_MB}`,
    'enable_noobj_cache',
    'stat_cache_expire=86400',
  ];
  return [FILE_VIEW_BUCKET, layout.savedView, '-o', options.join(',')];
}

/** `fuse-overlayfs` stacking the change layer on the saved view at the storage root. */
export function changeLayerArguments(layout: ProjectFolderLayout): string[] {
  return ['-o', `lowerdir=${layout.savedView},upperdir=${layout.changes},workdir=${layout.work},allow_other`, layout.storageRoot];
}
