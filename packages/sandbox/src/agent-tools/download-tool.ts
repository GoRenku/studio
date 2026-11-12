import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createProjectFileLink, type DownloadLinkDependencies, type ProjectFileLink } from './download-links.js';
import { projectId, requireToolProject } from './project-context.js';
import { guardedTool, toolResult } from './tool-results.js';

export function registerDownloadTool(server: McpServer, deps: DownloadLinkDependencies): void {
  server.registerTool('renku_download', {
    title: 'Download project files',
    description: 'One-hour download links for files in the current project, by project-relative path. Download them with curl or a browser.',
    inputSchema: { paths: z.array(z.string().min(1).max(1024)).min(1).max(50) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult({ links: await downloadLinks(deps, input.paths) })));
}

async function downloadLinks(deps: DownloadLinkDependencies, paths: string[]): Promise<ProjectFileLink[]> {
  const project = await requireToolProject();
  const id = await projectId(project);
  const links = [];
  for (const relativePath of paths) {
    links.push(await createProjectFileLink(deps, project, id, relativePath));
  }
  return links;
}
