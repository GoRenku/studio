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
import { validateProjectName } from '@gorenku/studio-core/server';
import type { AccountProjectLibrary } from './account-project-library.js';
import { projectAlreadyExists, projectDatabaseInProjectObject, projectNotInLibrary } from './database-host-errors.js';

/**
 * The ProjectDatabaseHost of an AccountObject: it lists and deletes the
 * account's Projects through the library and refuses to open, create or
 * migrate one, because each Project's database lives in its own ProjectObject.
 * A Project the account does not have is refused as Core refuses it on a
 * person's own computer, and so is a name a new Project cannot take, so a
 * command that runs here for want of a Project gets the same answer.
 */
export class AccountObjectProjectDatabaseHost implements ProjectDatabaseHost {
  readonly #library: AccountProjectLibrary;

  constructor(library: AccountProjectLibrary) {
    this.#library = library;
  }

  async openProject(input: OpenProjectInput): Promise<OpenedProject> {
    throw await this.#refusal(input.projectName);
  }

  async createProject(input: CreateProjectDatabaseInput): Promise<OpenedProject> {
    validateProjectName(input.projectName);
    const library = await this.#library.listProjects();
    if (library.projects.some((project) => project.projectName === input.projectName)) {
      throw projectAlreadyExists(input.projectName, `${library.storageRoot}/${input.projectName}`);
    }
    throw projectDatabaseInProjectObject(input.projectName);
  }

  async migrateProject(input: MigrateProjectInput): Promise<ProjectMigrationResult> {
    throw await this.#refusal(input.projectName);
  }

  async listProjects(): Promise<ProjectLibrary> {
    return await this.#library.listProjects();
  }

  async deleteProject(input: DeleteLibraryProjectInput): Promise<DeletedLibraryProject> {
    return await this.#library.deleteProject(input.projectName);
  }

  async #refusal(projectName: string): Promise<Error> {
    const library = await this.#library.listProjects();
    return library.projects.some((project) => project.projectName === projectName) ? projectDatabaseInProjectObject(projectName) : projectNotInLibrary(projectName);
  }
}
