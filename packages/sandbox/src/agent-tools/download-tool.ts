import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { LinksClient } from '../links/links-client.js';
import { hashFile } from '../saver/file-scan.js';
import type { StorageClient } from '../saver/storage-client.js';
import { uploadStoredFile } from '../saver/stored-file-upload.js';
import { projectId, requireToolProject, resolveInsideProject } from './project-context.js';
import { guardedTool, sandboxError, toolResult } from './tool-results.js';

export function registerDownloadTool(server: McpServer, deps: { storage: StorageClient; links: LinksClient }): void {
  server.registerTool('renku_download', {
    title: 'Download project files',
    description: 'One-hour download links for files in the current project, by project-relative path. Download them with curl or a browser.',
    inputSchema: { paths: z.array(z.string().min(1).max(1024)).min(1).max(50) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult({ links: await downloadLinks(deps, input.paths) })));
}

async function downloadLinks(deps: { storage: StorageClient; links: LinksClient }, paths: string[]): Promise<{ path: string; url: string; expiresAt: string }[]> {
  const project = await requireToolProject();
  const id = await projectId(project);
  const links = [];
  for (const relativePath of paths) {
    const absolute = resolveInsideProject(project, relativePath, 'SANDBOX_DOWNLOAD_NOT_FOUND');
    const stats = await fs.stat(absolute).catch(() => null);
    if (!stats?.isFile()) {
      throw sandboxError('SANDBOX_DOWNLOAD_NOT_FOUND', `${relativePath} is not a file in project ${project.projectName}.`);
    }
    const hash = await hashFile(absolute);
    // Files not yet in storage go up first, so the link outlives the sandbox's sleep.
    await uploadStoredFile(deps.storage, id, absolute, { hash, size: stats.size });
    const link = await deps.links.createDownloadLink(id, hash, path.basename(relativePath));
    links.push({ path: relativePath, url: link.url, expiresAt: link.expiresAt });
  }
  return links;
}
