import type { DurableSqlStorage } from '../database/durable-database-session.js';

/**
 * The account's Project rewinds in its AccountObject's SQLite. A Project's
 * own storage is rewound by a restore, so its undo bookmark is kept here:
 * one row per rewind, with the time it went back to, when it ran, when it
 * was undone, and when its last restore (the rewind, or its undo) finished.
 */
const PROJECT_RESTORE_TABLE = `CREATE TABLE IF NOT EXISTS project_restore (
  restore_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  restored_to_ms INTEGER NOT NULL,
  undo_bookmark TEXT NOT NULL,
  restored_at_ms INTEGER NOT NULL,
  undone_at_ms INTEGER,
  finished_ms INTEGER
)`;

type RestoreRow = {
  restore_id: string;
  project_id: string;
  restored_to_ms: number;
  undo_bookmark: string;
  restored_at_ms: number;
  undone_at_ms: number | null;
  finished_ms: number | null;
};

/** One rewind of a Project, as the AccountObject keeps it. */
export interface ProjectRestoreRecord {
  restoreId: string;
  projectId: string;
  restoredToMs: number;
  undoBookmark: string;
  restoredAtMs: number;
  undoneAtMs: number | null;
  /** When its restore last finished; null while the restored Project's blobs and summary still need it. */
  finishedMs: number | null;
}

/** What a ProjectObject records as it rewinds, before it restarts. */
export interface NewProjectRestore {
  restoreId: string;
  projectId: string;
  restoredToMs: number;
  undoBookmark: string;
}

function toRecord(row: RestoreRow): ProjectRestoreRecord {
  return {
    restoreId: row.restore_id,
    projectId: row.project_id,
    restoredToMs: row.restored_to_ms,
    undoBookmark: row.undo_bookmark,
    restoredAtMs: row.restored_at_ms,
    undoneAtMs: row.undone_at_ms,
    finishedMs: row.finished_ms,
  };
}

export class ProjectRestores {
  readonly #storage: DurableSqlStorage;

  constructor(input: { storage: DurableSqlStorage }) {
    this.#storage = input.storage;
    input.storage.sql.exec(PROJECT_RESTORE_TABLE);
  }

  record(restore: NewProjectRestore, now = Date.now()): void {
    this.#storage.sql.exec(
      'INSERT INTO project_restore (restore_id, project_id, restored_to_ms, undo_bookmark, restored_at_ms) VALUES (?, ?, ?, ?, ?)',
      restore.restoreId, restore.projectId, restore.restoredToMs, restore.undoBookmark, now,
    );
  }

  /** The rewind is undone; its restore has to finish again. */
  markUndone(restoreId: string, now = Date.now()): void {
    this.#storage.sql.exec('UPDATE project_restore SET undone_at_ms = ?, finished_ms = NULL WHERE restore_id = ?', now, restoreId);
  }

  markFinished(restoreId: string, now = Date.now()): void {
    this.#storage.sql.exec('UPDATE project_restore SET finished_ms = ? WHERE restore_id = ?', now, restoreId);
  }

  find(restoreId: string): ProjectRestoreRecord | null {
    const row = this.#storage.sql.exec<RestoreRow>('SELECT * FROM project_restore WHERE restore_id = ?', restoreId).toArray()[0];
    return row ? toRecord(row) : null;
  }

  /** The Project's last rewind, undone or not. */
  latest(projectId: string): ProjectRestoreRecord | null {
    const row = this.#storage.sql
      .exec<RestoreRow>('SELECT * FROM project_restore WHERE project_id = ? ORDER BY restored_at_ms DESC, restore_id DESC LIMIT 1', projectId)
      .toArray()[0];
    return row ? toRecord(row) : null;
  }

  unfinished(): ProjectRestoreRecord[] {
    return this.#storage.sql.exec<RestoreRow>('SELECT * FROM project_restore WHERE finished_ms IS NULL ORDER BY restored_at_ms').toArray().map(toRecord);
  }

  /** A deleted Project's rewinds go with it. */
  forgetProject(projectId: string): void {
    this.#storage.sql.exec('DELETE FROM project_restore WHERE project_id = ?', projectId);
  }
}
