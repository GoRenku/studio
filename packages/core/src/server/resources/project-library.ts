import type { ProjectLibrary } from '../../client/index.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';

/** The Project Library, its Projects sorted by title. */
export async function listLibrary(
  input: RenkuConfigPathOptions = {}
): Promise<ProjectLibrary> {
  const library = await currentCoreHost().projects.listProjects(input);
  return {
    storageRoot: library.storageRoot,
    projects: [...library.projects].sort((a, b) => a.title.localeCompare(b.title)),
  };
}
