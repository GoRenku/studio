import type { DatabaseSession } from '../database/lifecycle/store.js';
import { LocalProjectFileStore } from './local-project-file-store.js';
import type { ProjectFileStore } from './project-file-store.js';

/** The file store of a Project opened from a folder on this computer, guarded by its database session. */
export function openProjectFileStore(projectFolder: string, session: DatabaseSession): ProjectFileStore {
  return new LocalProjectFileStore({ projectFolder, inTransaction: () => session.inTransaction() });
}
