import { currentCoreHost } from '../../core-host/core-host.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import type { OpenedProject } from '../host/project-database-host.js';

/** Opens a named Project with a session shared for the life of the process. */
export async function openProjectSession(
  input: RenkuConfigPathOptions & { projectName: string }
): Promise<OpenedProject> {
  return await currentCoreHost().projects.openProject({ ...input, lifetime: 'project' });
}
