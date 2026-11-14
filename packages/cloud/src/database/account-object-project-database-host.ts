import type {
  CreateProjectDatabaseInput,
  DeletedLibraryProject,
  DeleteLibraryProjectInput,
  MigrateProjectInput,
  OpenedProject,
  OpenProjectInput,
  ProjectDatabaseHost,
  ProjectLibrary,
  ProjectMigrationResult,
} from '@gorenku/studio-core/server';
import type { AccountProjectLibrary } from './account-project-library.js';
import { projectDatabaseInProjectObject } from './database-host-errors.js';

/**
 * The ProjectDatabaseHost of an AccountObject: it lists and deletes the
 * account's Projects through the library and refuses to open, create or
 * migrate one, because each Project's database lives in its own ProjectObject.
 */
export class AccountObjectProjectDatabaseHost implements ProjectDatabaseHost {
  readonly #library: AccountProjectLibrary;

  constructor(library: AccountProjectLibrary) {
    this.#library = library;
  }

  async openProject(input: OpenProjectInput): Promise<OpenedProject> {
    throw projectDatabaseInProjectObject(input.projectName);
  }

  async createProject(input: CreateProjectDatabaseInput): Promise<OpenedProject> {
    throw projectDatabaseInProjectObject(input.projectName);
  }

  async migrateProject(input: MigrateProjectInput): Promise<ProjectMigrationResult> {
    throw projectDatabaseInProjectObject(input.projectName);
  }

  async listProjects(): Promise<ProjectLibrary> {
    return await this.#library.listProjects();
  }

  async deleteProject(input: DeleteLibraryProjectInput): Promise<DeletedLibraryProject> {
    return await this.#library.deleteProject(input.projectName);
  }
}
