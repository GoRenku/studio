import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ProjectFileLink, ProjectFolderArchive } from '../project-object/project-file-links.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireCurrentProject, type AgentToolContext } from './agent-tool-context.js';
import { guardedTool, toolError, toolResult } from './tool-results.js';

const DOWNLOAD_TOOL_DESCRIPTION = [
  'Links to files and folders in the current project, by project-relative path.',
  'paths (up to 50) gives one-hour download links; every link serves byte ranges, so ffprobe or ffmpeg can read a file without downloading all of it.',
  'folders (up to 10) gives each folder\'s contents as one .tar archive, with the list of files it holds by project-relative path; unpack it into a folder with tar -xf <archive> -C <folder>.',
  'providerInput: true gives 24-hour links for paths, served with the file\'s real content type, for a provider to fetch as reference inputs.',
].join(' ');

const downloadInput = {
  paths: z.array(z.string().min(1).max(1024)).max(50).optional().describe('Project-relative file paths, such as cast/ada/candidate.png.'),
  folders: z.array(z.string().min(1).max(1024)).max(10).optional().describe('Project-relative folders, each returned as one .tar archive.'),
  providerInput: z.boolean().optional().describe('Make 24-hour links for a provider to fetch, served with the real content type. Files only.'),
};

interface DownloadInput {
  paths?: string[];
  folders?: string[];
  providerInput?: boolean;
}

export function registerDownloadTool(server: McpServer, context: AgentToolContext): void {
  server.registerTool('renku_download', {
    title: 'Download project files',
    description: DOWNLOAD_TOOL_DESCRIPTION,
    inputSchema: downloadInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult(await download(context, input))));
}

/** The current Project's object signs the links; the front door streams the bytes from R2 when they are fetched. */
async function download(context: AgentToolContext, input: DownloadInput): Promise<{ files: ProjectFileLink[]; folders: ProjectFolderArchive[] }> {
  const paths = input.paths ?? [];
  const folders = input.folders ?? [];
  if (paths.length === 0 && folders.length === 0) {
    throw toolError('CLOUD_DOWNLOAD_INVALID', 'Pass paths, folders or both.');
  }
  if (input.providerInput && folders.length > 0) {
    throw toolError('CLOUD_DOWNLOAD_INVALID', 'Provider-input links are for files; a folder comes only as a download archive.', 'Ask for the folder in a separate call without providerInput.');
  }
  const { object } = await requireCurrentProject(context);
  return {
    files: paths.length > 0 ? await unwrapRpc(object.linkFiles(paths, input.providerInput ? 'provider-input' : 'download')) : [],
    folders: folders.length > 0 ? await unwrapRpc(object.linkFolders(folders)) as ProjectFolderArchive[] : [],
  };
}
