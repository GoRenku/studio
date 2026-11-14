import { ProjectDataError } from '../project-data-error.js';
import type { ProjectLibrary, ProjectSummary } from '../../client/index.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import type { LibraryProject } from '../database/host/project-database-host.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readProjectFromSession } from './full-project.js';

export async function listLibrary(
  input: RenkuConfigPathOptions = {}
): Promise<ProjectLibrary> {
  const listing = await currentCoreHost().projects.listProjects(input);
  const projects: ProjectSummary[] = [];

  for (const libraryProject of listing.projects) {
    projects.push(await readProjectSummary(listing.storageRoot, libraryProject));
  }

  projects.sort((a, b) => a.title.localeCompare(b.title));

  return {
    storageRoot: listing.storageRoot,
    projects,
  };
}

async function readProjectSummary(storageRoot: string, { projectName, projectFolder }: LibraryProject): Promise<ProjectSummary> {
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
    return {
      projectName,
      title: projectName,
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
