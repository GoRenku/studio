import path from 'node:path';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import { createProjectFileLink, type DownloadLinkDependencies } from '../../agent-tools/download-links.js';
import { projectId, resolveToolProject, type ToolProject } from '../../agent-tools/project-context.js';
import { sandboxError } from '../../agent-tools/tool-results.js';
import type { ControlRoute } from '../control-process.js';
import { isLoopbackRequest, readJsonBody, writeJson, writeJsonError } from '../http-listener.js';

/** Where commands in the container ask for provider-input links. */
export const PROVIDER_INPUT_LINKS_PATH = '/provider-input-links';

interface ProviderInputLinksRequest {
  projectFolder: string;
  paths: string[];
}

/**
 * POST /provider-input-links `{ projectFolder, paths }`: a 24-hour link for
 * each project file, served with its real content type, for a provider to
 * fetch as a reference input. Only processes inside the container may ask.
 */
export function providerInputLinksRoute(deps: DownloadLinkDependencies): ControlRoute {
  return async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJsonError(response, 403, 'SANDBOX_CONTROL_LOOPBACK_ONLY', `${PROVIDER_INPUT_LINKS_PATH} is answered only inside the sandbox.`);
      return;
    }
    const input = readLinksRequest((await readJsonBody(request))?.json);
    if (!input) {
      writeJsonError(response, 400, 'SANDBOX_PROVIDER_INPUT_LINKS_INVALID', 'Send { projectFolder, paths } with an absolute project folder and project-relative file paths.');
      return;
    }
    try {
      const project = await requireProjectFolder(input.projectFolder);
      const id = await projectId(project);
      const links = [];
      for (const relativePath of input.paths) {
        const link = await createProjectFileLink(deps, project, id, relativePath, 'provider-input');
        links.push({ path: link.path, url: link.url, expiresAt: link.expiresAt, contentType: link.contentType });
      }
      writeJson(response, 200, { links });
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      writeJsonError(response, error.code === 'SANDBOX_DOWNLOAD_NOT_FOUND' ? 404 : 400, error.code, error.message);
    }
  };
}

function readLinksRequest(json: unknown): ProviderInputLinksRequest | null {
  const body = json as { projectFolder?: unknown; paths?: unknown } | null | undefined;
  if (typeof body?.projectFolder !== 'string' || !path.isAbsolute(body.projectFolder) || !Array.isArray(body.paths)) {
    return null;
  }
  const paths = body.paths.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
  return paths.length > 0 && paths.length === body.paths.length ? { projectFolder: body.projectFolder, paths } : null;
}

/** The project whose folder this is; a folder that is not a project in the storage root is refused. */
async function requireProjectFolder(projectFolder: string): Promise<ToolProject> {
  const project = await resolveToolProject(path.basename(projectFolder));
  if (!project || project.projectFolder !== path.resolve(projectFolder)) {
    throw sandboxError('SANDBOX_PROJECT_NOT_FOUND', `${projectFolder} is not a project folder in Renku's storage root.`);
  }
  return project;
}
