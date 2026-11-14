import { readProjectReference } from './database/access/project.js';
import { openProjectSession } from './database/lifecycle/active-session.js';
import { openCurrentProjectHandle } from './database/lifecycle/current-project.js';
import type { DatabaseSession } from './database/lifecycle/store.js';
import type { RenkuConfigPathOptions } from './config/index.js';
import type { ProjectFileStore } from './project-files/project-file-store.js';

/** The open Project an operation acts on: the named Project, or the current authoring Project. */
export interface ProjectOperationHandle {
  session: DatabaseSession;
  projectFolder: string;
  files: ProjectFileStore;
  project: { id: string; projectName: string };
}

export async function withProject<T>(
  input: RenkuConfigPathOptions & { projectName?: string },
  operation: (handle: ProjectOperationHandle) => Promise<T> | T
): Promise<T> {
  const handle = input.projectName
    ? await openProjectSession({ projectName: input.projectName, homeDir: input.homeDir })
    : await openCurrentProjectHandle(input).then(({ currentProject, session, files }) => ({
        projectFolder: currentProject.projectFolder,
        session,
        files,
      }));
  try {
    return await operation({ ...handle, project: readProjectReference(handle.session) });
  } finally {
    handle.session.close();
  }
}
