import { resolveRenkuStorageRoot } from '../../config/index.js';
import { resolveProjectFolder } from '../../files/project-paths.js';
import { openProjectFileStore } from '../../project-files/open-project-file-store.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import { openProjectStore, type DatabaseSession } from './store.js';

export interface OpenProjectSessionInput {
  projectName: string;
  homeDir?: string;
}

export interface OpenProjectSessionResult {
  projectFolder: string;
  session: DatabaseSession;
  files: ProjectFileStore;
}

export async function openProjectSession(
  input: OpenProjectSessionInput
): Promise<OpenProjectSessionResult> {
  const storageRoot = await resolveRenkuStorageRoot({ homeDir: input.homeDir });
  const projectFolder = resolveProjectFolder(storageRoot, input.projectName);
  const session = openProjectStore({
    projectFolder,
    create: false,
    lifetime: 'project',
  });
  return {
    projectFolder,
    session,
    files: openProjectFileStore(projectFolder, session),
  };
}
