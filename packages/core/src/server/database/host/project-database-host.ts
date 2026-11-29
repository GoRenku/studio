import type { ProjectLibrary } from '../../../client/index.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import type { ProjectDatabasePreMigrationBackupReport } from '../lifecycle/project-database-backups.js';
import type { DatabaseSession } from '../lifecycle/store.js';

/** One open Project: its database session and its files. */
export interface OpenedProject {
  projectName: string;
  /** Where the Project lives, for answers that show it; never used to reach files. */
  projectFolder: string;
  session: DatabaseSession;
  files: ProjectFileStore;
}

/**
 * How long a session stays open: `project` sessions are shared for the life of
 * the process and `close()` leaves them open; `operation` sessions close when
 * the operation calls `close()`.
 */
export type ProjectSessionLifetime = 'project' | 'operation';

export interface OpenProjectInput extends RenkuConfigPathOptions {
  projectName: string;
  lifetime: ProjectSessionLifetime;
}

export interface CreateProjectDatabaseInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface MigrateProjectInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface ProjectMigrationResult {
  projectFolder: string;
  databasePath: string;
  preMigrationBackup: ProjectDatabasePreMigrationBackupReport | null;
}

export interface DeleteLibraryProjectInput extends RenkuConfigPathOptions {
  projectName: string;
}

export interface DeletedLibraryProject {
  projectFolder: string;
}

/**
 * Where Project databases live and how they are listed, opened, created,
 * brought to the current schema and deleted. The local edition keeps each
 * database in its Project folder; the cloud edition keeps it in the Project's
 * Durable Object.
 */
export interface ProjectDatabaseHost {
  /** Opens an existing Project, bringing its database to the current schema first. */
  openProject(input: OpenProjectInput): Promise<OpenedProject>;
  /** Creates an empty Project at the current schema and opens it for one operation. */
  createProject(input: CreateProjectDatabaseInput): Promise<OpenedProject>;
  /** Brings an existing Project's database to the current schema now. */
  migrateProject(input: MigrateProjectInput): Promise<ProjectMigrationResult>;
  /**
   * The Projects of the Project Library, each with the summary the library
   * shows. A Project that cannot be read is listed with its validation error.
   */
  listProjects(input: RenkuConfigPathOptions): Promise<ProjectLibrary>;
  /** Deletes an existing Project, its database and its files. */
  deleteProject(input: DeleteLibraryProjectInput): Promise<DeletedLibraryProject>;
}
