import fs from 'node:fs/promises';
import path from 'node:path';
import { createProjectDataService, resolveRenkuStorageRoot } from '@gorenku/studio-core/server';
import { readCurrentProject } from '@gorenku/studio-core/server/project-selection';
import { sandboxError } from './tool-results.js';

/** The project a tool call works in: its folder name, folder and durable id. */
export interface ToolProject {
  projectName: string;
  projectFolder: string;
}

/**
 * The project named with --project, or Renku's current project. Commands run
 * in this folder so the paths skills pass (tmp/operations/...) mean what they
 * mean locally.
 */
export async function resolveToolProject(explicitProject: string | undefined): Promise<ToolProject | null> {
  const projectName = explicitProject ?? (await readCurrentProject())?.projectName;
  if (!projectName) {
    return null;
  }
  const storageRoot = await resolveRenkuStorageRoot();
  const projectFolder = path.resolve(storageRoot, projectName);
  if (path.dirname(projectFolder) !== path.resolve(storageRoot) || !(await fs.stat(projectFolder).then((stats) => stats.isDirectory(), () => false))) {
    throw sandboxError('SANDBOX_PROJECT_NOT_FOUND', `There is no project folder named ${projectName}.`, 'Run renku_command with ["project", "current"] or create the project first.');
  }
  return { projectName, projectFolder };
}

export async function requireToolProject(): Promise<ToolProject> {
  const project = await resolveToolProject(undefined);
  if (!project) {
    throw sandboxError('SANDBOX_PROJECT_REQUIRED', 'No current project is open.', 'Open one with renku_command ["project", "open", "<name>"].');
  }
  return project;
}

export async function projectId(project: ToolProject): Promise<string> {
  return (await createProjectDataService().resolveStudioProjectRef({ projectName: project.projectName })).id;
}

/** A path inside the project folder, from a project-relative path; anything else is refused. */
export function resolveInsideProject(project: ToolProject, relativePath: string, code: string): string {
  const absolute = path.resolve(project.projectFolder, relativePath);
  if (path.isAbsolute(relativePath) || !absolute.startsWith(`${project.projectFolder}${path.sep}`)) {
    throw sandboxError(code, `${relativePath} is not a path inside project ${project.projectName}.`, 'Pass a project-relative path such as cast/ada/candidate.png.');
  }
  return absolute;
}
