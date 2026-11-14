import fs from 'node:fs/promises';
import path from 'node:path';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectLibrary, ProjectSummary } from '../../client/index.js';
import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../config/index.js';
import {
  resolveProjectDatabasePath,
  resolveProjectFolder,
} from '../files/project-paths.js';
import { currentCoreHost } from '../core-host/core-host.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readProjectFromSession } from './full-project.js';

export async function listLibrary(
  input: RenkuConfigPathOptions = {}
): Promise<ProjectLibrary> {
  const storageRoot = await resolveRenkuStorageRoot(input);
  return await readProjectLibrary({ storageRoot });
}

export async function readProjectLibrary(input: {
  storageRoot: string;
}): Promise<ProjectLibrary> {
  await assertDirectory(input.storageRoot, 'Configured storageRoot');
  const entries = await fs.readdir(input.storageRoot, { withFileTypes: true });
  const projects: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const projectFolder = resolveProjectFolder(input.storageRoot, entry.name);
    if (!(await fileExists(resolveProjectDatabasePath(projectFolder)))) {
      continue;
    }

    projects.push(await readProjectSummary(input.storageRoot, entry.name, projectFolder));
  }

  projects.sort((a, b) => a.title.localeCompare(b.title));

  return {
    storageRoot: input.storageRoot,
    projects,
  };
}

async function readProjectSummary(storageRoot: string, projectName: string, projectFolder: string): Promise<ProjectSummary> {
  let session: DatabaseSession | null = null;
  try {
    ({ session } = await currentCoreHost().projects.openProject({ storageRoot, projectName, lifetime: 'operation' }));
    const project = readProjectFromSession({ session, projectFolder });
    return {
      projectName: project.projectName,
      title: project.title,
      folderPath: projectFolder,
      coverImage: project.coverImage,
      logline: project.logline,
      counts: project.counts,
      validationError: null,
    };
  } catch (error) {
    const folderName = path.basename(projectFolder);
    return {
      projectName: folderName,
      title: folderName,
      folderPath: projectFolder,
      coverImage: null,
      counts: null,
      validationError:
        error instanceof ProjectDataError
          ? { code: error.code, message: error.message, suggestion: error.suggestion }
          : {
              code: 'PROJECT_DATA022',
              message: error instanceof Error ? error.message : String(error),
            },
    };
  } finally {
    session?.close();
  }
}

async function assertDirectory(targetPath: string, label: string): Promise<void> {
  const stats = await fs.stat(targetPath);
  if (!stats.isDirectory()) {
    throw new ProjectDataError(
      'PROJECT_DATA023',
      `${label} is not a directory: ${targetPath}`
    );
  }
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    const stats = await fs.stat(targetPath);
    return stats.isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
