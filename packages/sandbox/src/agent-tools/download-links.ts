import fs from 'node:fs/promises';
import path from 'node:path';
import { contentTypeFor } from '../links/content-types.js';
import type { LinksClient } from '../links/links-client.js';
import { hashFile } from '../saver/file-scan.js';
import type { StorageClient } from '../saver/storage-client.js';
import { uploadStoredFile } from '../saver/stored-file-upload.js';
import { resolveInsideProject, type ToolProject } from './project-context.js';
import { sandboxError } from './tool-results.js';

export interface DownloadLinkDependencies {
  storage: StorageClient;
  links: LinksClient;
}

/**
 * `download`: a one-hour link that serves the file as a download.
 * `provider-input`: a 24-hour link a provider fetches, served with the file's real content type.
 */
export type ProjectFileLinkKind = 'download' | 'provider-input';

/** A link to one project file, with the size and content type it is served with. */
export interface ProjectFileLink {
  path: string;
  url: string;
  expiresAt: string;
  size: number;
  contentType: string;
}

/**
 * Stores a project file by its hash, then makes its link. Files not yet in
 * storage go up first, so the link outlives the sandbox's sleep.
 */
export async function createProjectFileLink(deps: DownloadLinkDependencies, project: ToolProject, projectId: string, relativePath: string, kind: ProjectFileLinkKind): Promise<ProjectFileLink> {
  const absolute = resolveInsideProject(project, relativePath, 'SANDBOX_DOWNLOAD_NOT_FOUND');
  const stats = await fs.stat(absolute).catch(() => null);
  if (!stats?.isFile()) {
    throw sandboxError('SANDBOX_DOWNLOAD_NOT_FOUND', `${relativePath} is not a file in project ${project.projectName}.`);
  }
  const hash = await hashFile(absolute);
  await uploadStoredFile(deps.storage, projectId, absolute, { hash, size: stats.size });
  const contentType = contentTypeFor(relativePath);
  const link = kind === 'download'
    ? await deps.links.createDownloadLink(projectId, hash, path.basename(relativePath))
    : await deps.links.createProviderInputLink(projectId, hash, path.basename(relativePath), contentType);
  return { path: relativePath, url: link.url, expiresAt: link.expiresAt, size: stats.size, contentType };
}
