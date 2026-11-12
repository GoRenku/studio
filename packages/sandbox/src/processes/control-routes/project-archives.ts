import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { BusyState } from '../../activity/busy-state.js';
import type { DownloadLinkDependencies } from '../../agent-tools/download-links.js';
import { createProjectArchive, createProjectFolderArchive } from '../../agent-tools/folder-archives.js';
import { projectId, resolveToolProject, type ToolProject } from '../../agent-tools/project-context.js';
import { sandboxError } from '../../agent-tools/tool-results.js';
import type { ControlRoute } from '../control-process.js';
import { readJsonBody, writeJson, writeJsonError } from '../http-listener.js';

/** Where the front door asks, through the account's Durable Object, for a project download. */
export const PROJECT_ARCHIVES_PATH = '/project-archives';

const NOT_FOUND_CODES: ReadonlySet<string> = new Set(['SANDBOX_PROJECT_NOT_FOUND', 'SANDBOX_DOWNLOAD_NOT_FOUND']);

interface ProjectArchiveRequest {
  projectName: string;
  folder?: string;
}

export interface ProjectArchivesDependencies extends DownloadLinkDependencies {
  busy: BusyState;
}

/**
 * POST /project-archives `{ projectName, folder? }`: the whole project, or
 * one of its folders, as one `.tar` with a one-hour download link and the
 * files it holds. The person asks for it on the front door's project
 * downloads page. The sandbox stays awake until the archive is stored.
 */
export function projectArchivesRoute(deps: ProjectArchivesDependencies): ControlRoute {
  return async (request, response) => {
    const input = readArchiveRequest((await readJsonBody(request))?.json);
    if (!input) {
      writeJsonError(response, 400, 'SANDBOX_PROJECT_ARCHIVE_INVALID', 'Send { projectName, folder? }: a project folder name and, for one folder, its project-relative path.');
      return;
    }
    const end = deps.busy.begin('archive');
    try {
      const project = await requireNamedProject(input.projectName);
      const id = await projectId(project);
      const archive = input.folder === undefined
        ? await createProjectArchive(deps, project, id)
        : await createProjectFolderArchive(deps, project, id, input.folder);
      writeJson(response, 200, { archiveUrl: archive.archiveUrl, expiresAt: archive.expiresAt, files: archive.files });
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      writeJsonError(response, NOT_FOUND_CODES.has(error.code) ? 404 : 400, error.code, error.message);
    } finally {
      end();
    }
  };
}

function readArchiveRequest(json: unknown): ProjectArchiveRequest | null {
  const body = json as { projectName?: unknown; folder?: unknown } | null | undefined;
  if (typeof body?.projectName !== 'string' || !body.projectName) {
    return null;
  }
  if (body.folder === undefined) {
    return { projectName: body.projectName };
  }
  return typeof body.folder === 'string' && body.folder ? { projectName: body.projectName, folder: body.folder } : null;
}

async function requireNamedProject(projectName: string): Promise<ToolProject> {
  const project = await resolveToolProject(projectName);
  if (!project) {
    throw sandboxError('SANDBOX_PROJECT_NOT_FOUND', `There is no project folder named ${projectName}.`);
  }
  return project;
}
