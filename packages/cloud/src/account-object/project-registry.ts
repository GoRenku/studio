import {
  validateProjectName,
  type DeletedLibraryProject,
  type ProjectLibrary,
  type ProjectSummary,
} from '@gorenku/studio-core/server';
import type { AccountProjectLibrary } from '../database/account-project-library.js';
import { cloudProjectFolder, cloudStorageRoot } from '../database/cloud-project-locations.js';
import { projectAlreadyExists, projectNotInLibrary } from '../database/database-host-errors.js';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { projectTransferInProgress, projectTransferTargetExists } from '../transfers/transfer-errors.js';

/**
 * The account's Projects in its AccountObject's SQLite: each Project name
 * with the id of its ProjectObject and the summary the library shows, which
 * the ProjectObject sends after each change. A row without a title has not
 * sent its summary yet.
 */
const PROJECT_REGISTRY_TABLE = `CREATE TABLE IF NOT EXISTS project_registry (
  project_name TEXT PRIMARY KEY,
  project_id TEXT UNIQUE NOT NULL,
  title TEXT,
  logline TEXT,
  cover_image_json TEXT,
  counts_json TEXT,
  validation_error_json TEXT,
  created_ms INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
)`;

/**
 * Projects on their way in from `renku cloud upload`: each name with the id
 * of the ProjectObject that receives it. The name is taken while the
 * transfer runs, and the Project joins the registry when it finishes; a
 * transfer with no request for seven days frees the name again.
 */
const PROJECT_TRANSFER_TABLE = `CREATE TABLE IF NOT EXISTS project_transfer (
  project_name TEXT PRIMARY KEY,
  project_id TEXT UNIQUE NOT NULL,
  started_ms INTEGER NOT NULL
)`;

type RegistryRow = {
  project_name: string;
  project_id: string;
  title: string | null;
  logline: string | null;
  cover_image_json: string | null;
  counts_json: string | null;
  validation_error_json: string | null;
  created_ms: number;
};

/** A Project of the registry: its name, its object, the title the library shows and when it was created. */
export interface ProjectRegistration {
  projectName: string;
  projectId: string;
  title: string;
  createdMs: number;
}

function parseJson<T>(text: string | null): T | null {
  return text === null ? null : (JSON.parse(text) as T);
}

function toJson(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function toRegistration(row: RegistryRow): ProjectRegistration {
  return { projectName: row.project_name, projectId: row.project_id, title: row.title ?? row.project_name, createdMs: row.created_ms };
}

export interface ProjectRegistryInput {
  storage: DurableSqlStorage;
  accountId: string;
  /** Deletes a Project's database and files in its ProjectObject. */
  deleteProjectObject(projectId: string): Promise<void>;
}

export class ProjectRegistry implements AccountProjectLibrary {
  readonly #input: ProjectRegistryInput;

  constructor(input: ProjectRegistryInput) {
    this.#input = input;
    input.storage.sql.exec(PROJECT_REGISTRY_TABLE);
    input.storage.sql.exec(PROJECT_TRANSFER_TABLE);
  }

  /** The id of the Project's object, or null when the account has no Project of this name. */
  resolve(projectName: string): { projectId: string } | null {
    const row = this.#row(projectName);
    return row ? { projectId: row.project_id } : null;
  }

  /** The Project's registration, or null when the account has no Project of this name. */
  registration(projectName: string): ProjectRegistration | null {
    const row = this.#row(projectName);
    return row ? toRegistration(row) : null;
  }

  /** Every Project of the account, by name. */
  registrations(): ProjectRegistration[] {
    return this.#input.storage.sql.exec<RegistryRow>('SELECT * FROM project_registry ORDER BY project_name').toArray().map(toRegistration);
  }

  /** Records a new Project under a name Core accepts and no Project of this account uses yet. */
  allocate(projectName: string): { projectId: string } {
    validateProjectName(projectName);
    return this.#input.storage.transactionSync(() => {
      if (this.#row(projectName)) throw projectAlreadyExists(projectName, cloudProjectFolder(this.#input.accountId, projectName));
      if (this.#incomingRow(projectName)) throw projectTransferInProgress(projectName);
      const projectId = crypto.randomUUID();
      const now = Date.now();
      this.#input.storage.sql.exec(
        'INSERT INTO project_registry (project_name, project_id, created_ms, updated_ms) VALUES (?, ?, ?, ?)',
        projectName, projectId, now, now,
      );
      return { projectId };
    });
  }

  /**
   * Takes a name for a Project on its way in, under a name Core accepts. A
   * name the account's Projects use is refused; a transfer of the same name
   * that did not finish goes on with its object.
   */
  reserveIncoming(projectName: string): { projectId: string; resumed: boolean } {
    validateProjectName(projectName);
    return this.#input.storage.transactionSync(() => {
      if (this.#row(projectName)) throw projectTransferTargetExists(projectName);
      const reserved = this.#incomingRow(projectName);
      if (reserved) return { projectId: reserved.project_id, resumed: true };
      const projectId = crypto.randomUUID();
      this.#input.storage.sql.exec('INSERT INTO project_transfer (project_name, project_id, started_ms) VALUES (?, ?, ?)', projectName, projectId, Date.now());
      return { projectId, resumed: false };
    });
  }

  /** The object of a Project on its way in, or null when no transfer of this name runs. */
  incoming(projectName: string): { projectId: string } | null {
    const reserved = this.#incomingRow(projectName);
    return reserved ? { projectId: reserved.project_id } : null;
  }

  /** A Project that arrived joins the registry, and the library lists it. */
  registerIncoming(projectName: string, projectId: string): void {
    this.#input.storage.transactionSync(() => {
      if (this.#incomingRow(projectName)?.project_id !== projectId) throw projectTransferInProgress(projectName);
      this.#input.storage.sql.exec('DELETE FROM project_transfer WHERE project_name = ?', projectName);
      const now = Date.now();
      this.#input.storage.sql.exec(
        'INSERT INTO project_registry (project_name, project_id, created_ms, updated_ms) VALUES (?, ?, ?, ?)',
        projectName, projectId, now, now,
      );
    });
  }

  /** Forgets a transfer whose object could not be readied, or that was abandoned. */
  releaseIncoming(projectName: string, projectId: string): void {
    this.#input.storage.sql.exec('DELETE FROM project_transfer WHERE project_name = ? AND project_id = ?', projectName, projectId);
  }

  /** Forgets a Project whose creation did not finish. */
  release(projectName: string, projectId: string): void {
    this.#input.storage.sql.exec('DELETE FROM project_registry WHERE project_name = ? AND project_id = ?', projectName, projectId);
  }

  /** Keeps the summary a ProjectObject sent; a summary from an object the registry no longer names is ignored. */
  recordSummary(projectId: string, summary: ProjectSummary): void {
    const now = Date.now();
    // The first summary arrives once the Project's database is complete, which is when its history begins.
    this.#input.storage.sql.exec(
      `UPDATE project_registry SET title = ?, logline = ?, cover_image_json = ?, counts_json = ?, validation_error_json = ?, updated_ms = ?,
         created_ms = CASE WHEN title IS NULL THEN ? ELSE created_ms END
       WHERE project_name = ? AND project_id = ?`,
      summary.title, summary.logline ?? null, toJson(summary.coverImage), toJson(summary.counts), toJson(summary.validationError), now, now,
      summary.projectName, projectId,
    );
  }

  async listProjects(): Promise<ProjectLibrary> {
    const rows = this.#input.storage.sql.exec<RegistryRow>('SELECT * FROM project_registry ORDER BY project_name').toArray();
    return { storageRoot: cloudStorageRoot(this.#input.accountId), projects: rows.map((row) => this.#summary(row)) };
  }

  /** Deletes the Project's database and files in its object, then its registry row. */
  async deleteProject(projectName: string): Promise<DeletedLibraryProject> {
    const row = this.#row(projectName);
    if (!row) throw projectNotInLibrary(projectName);
    await this.#input.deleteProjectObject(row.project_id);
    this.release(projectName, row.project_id);
    return { projectFolder: cloudProjectFolder(this.#input.accountId, projectName) };
  }

  #summary(row: RegistryRow): ProjectSummary {
    return {
      projectName: row.project_name,
      title: row.title ?? row.project_name,
      folderPath: cloudProjectFolder(this.#input.accountId, row.project_name),
      coverImage: parseJson(row.cover_image_json),
      ...(row.logline === null ? {} : { logline: row.logline }),
      counts: parseJson(row.counts_json),
      validationError: parseJson(row.validation_error_json),
    };
  }

  #incomingRow(projectName: string): { project_id: string } | null {
    return this.#input.storage.sql.exec<{ project_id: string }>('SELECT project_id FROM project_transfer WHERE project_name = ?', projectName).toArray()[0] ?? null;
  }

  #row(projectName: string): RegistryRow | null {
    return this.#input.storage.sql.exec<RegistryRow>('SELECT * FROM project_registry WHERE project_name = ?', projectName).toArray()[0] ?? null;
  }
}
