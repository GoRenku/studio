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
  ProjectSummary,
} from '@gorenku/studio-core/server';
import { readProjectLibrarySummary } from '@gorenku/studio-core/server';
import { CloudProjectFileStore } from '../files/cloud-project-file-store.js';
import { createFileIndexTables } from '../files/file-index-schema.js';
import type { AccountProjectLibrary } from './account-project-library.js';
import { cloudProjectFolder } from './cloud-project-locations.js';
import {
  assertBundledSchema,
  migrateToBundledSchema,
  projectDatabaseExists,
  type BundledProjectMigrations,
} from './bundled-project-migrations.js';
import {
  projectAlreadyExists,
  projectDatabaseNotFound,
  projectDatabaseUnprepared,
  projectObjectMismatch,
} from './database-host-errors.js';
import { openDurableDatabaseSession, type DurableDatabaseSession, type DurableSqlStorage } from './durable-database-session.js';
import { writeProjectDatabaseTemplate, type ProjectDatabaseTemplate } from './project-database-template.js';

export interface DurableProjectDatabaseHostInput {
  /** The ProjectObject's storage. */
  storage: DurableSqlStorage;
  bucket: R2Bucket;
  accountId: string;
  projectId: string;
  /** The one Project this object holds. */
  projectName: string;
  projectTemplate: ProjectDatabaseTemplate;
  migrations: BundledProjectMigrations;
  library: AccountProjectLibrary;
}

/**
 * The ProjectDatabaseHost of one ProjectObject: its Project's database is the
 * object's SQLite, run by Drizzle's durable-sqlite driver, and its files are
 * the index in that SQLite plus blobs in R2. Projects are listed and deleted
 * through the account's library.
 */
export class DurableProjectDatabaseHost implements ProjectDatabaseHost {
  readonly #input: DurableProjectDatabaseHostInput;
  readonly #session: DurableDatabaseSession;
  readonly #files: CloudProjectFileStore;
  readonly #projectFolder: string;
  #prepared = false;

  constructor(input: DurableProjectDatabaseHostInput) {
    this.#input = input;
    this.#session = openDurableDatabaseSession({
      storage: input.storage,
      databasePath: `durable-object://${input.accountId}/${input.projectId}`,
    });
    this.#files = new CloudProjectFileStore({
      storage: this.#session.storage,
      bucket: input.bucket,
      accountId: input.accountId,
      projectId: input.projectId,
      inTransaction: () => this.#session.inTransaction(),
    });
    this.#projectFolder = cloudProjectFolder(input.accountId, input.projectName);
  }

  /** This Project's files: the index in its SQLite and the blobs in R2. */
  get files(): CloudProjectFileStore {
    return this.#files;
  }

  /** How answers and errors name this Project's database. */
  get databasePath(): string {
    return this.#session.databasePath;
  }

  /** The object's SQLite as the Project database session runs it, for the cloud's own tables beside Core's. */
  get storage(): DurableSqlStorage {
    return this.#session.storage;
  }

  /**
   * Readies the database before the object serves requests: creates the file
   * index tables, then brings an existing Project to the bundled schema.
   */
  async prepare(): Promise<void> {
    createFileIndexTables(this.#session.storage);
    if (projectDatabaseExists(this.#session.storage)) {
      await migrateToBundledSchema(this.#session, this.#input.migrations);
    }
    this.#prepared = true;
  }

  async openProject(input: OpenProjectInput): Promise<OpenedProject> {
    this.#assertReadyFor(input.projectName);
    if (!projectDatabaseExists(this.#session.storage)) throw projectDatabaseNotFound(this.#session.databasePath);
    return this.#opened();
  }

  /** Starts the Project from the bundled template, in one transaction. */
  async createProject(input: CreateProjectDatabaseInput): Promise<OpenedProject> {
    this.#assertReadyFor(input.projectName);
    const storage = this.#session.storage;
    if (projectDatabaseExists(storage)) throw projectAlreadyExists(input.projectName, this.#projectFolder);
    storage.transactionSync(() => {
      writeProjectDatabaseTemplate(storage, this.#input.projectTemplate);
      assertBundledSchema(this.#session, this.#input.migrations.schemaGeneration);
    });
    return this.#opened();
  }

  /**
   * Starts the Project from rows written elsewhere, as the published sample
   * film or a Project moved in arrives: `write` writes its database and file
   * index in one transaction, then the database is brought to the bundled
   * schema as on any start.
   */
  async createProjectFromRows(write: (storage: DurableSqlStorage) => void): Promise<OpenedProject> {
    this.#assertReadyFor(this.#input.projectName);
    const storage = this.#session.storage;
    if (projectDatabaseExists(storage)) throw projectAlreadyExists(this.#input.projectName, this.#projectFolder);
    storage.transactionSync(() => write(storage));
    await migrateToBundledSchema(this.#session, this.#input.migrations);
    return this.#opened();
  }

  /** Runs the migration step of prepare(); point-in-time restore takes the place of a backup file. */
  async migrateProject(input: MigrateProjectInput): Promise<ProjectMigrationResult> {
    this.#assertReadyFor(input.projectName);
    if (!projectDatabaseExists(this.#session.storage)) throw projectDatabaseNotFound(this.#session.databasePath);
    await migrateToBundledSchema(this.#session, this.#input.migrations);
    return { projectFolder: this.#projectFolder, databasePath: this.#session.databasePath, preMigrationBackup: null };
  }

  /** What the account's library shows of this object's Project, or null before the Project is created. */
  readLibrarySummary(): ProjectSummary | null {
    if (!this.#prepared || !projectDatabaseExists(this.#session.storage)) return null;
    return readProjectLibrarySummary({ session: this.#session, projectFolder: this.#projectFolder });
  }

  async listProjects(): Promise<ProjectLibrary> {
    return await this.#input.library.listProjects();
  }

  async deleteProject(input: DeleteLibraryProjectInput): Promise<DeletedLibraryProject> {
    return await this.#input.library.deleteProject(input.projectName);
  }

  #opened(): OpenedProject {
    return { projectName: this.#input.projectName, projectFolder: this.#projectFolder, session: this.#session, files: this.#files };
  }

  #assertReadyFor(projectName: string): void {
    if (projectName !== this.#input.projectName) throw projectObjectMismatch(this.#input.projectName, projectName);
    if (!this.#prepared) throw projectDatabaseUnprepared(this.#session.databasePath);
  }
}
