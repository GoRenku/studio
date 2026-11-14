import { StructuredError } from '@gorenku/studio-diagnostics';
import type { DurableSqlStorage } from '../database/durable-database-session.js';

/** Which Project a ProjectObject holds, recorded by the AccountObject when it creates the Project. */
export interface ProjectIdentity {
  accountId: string;
  projectId: string;
  projectName: string;
}

const PROJECT_IDENTITY_TABLE = `CREATE TABLE IF NOT EXISTS project_identity (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_name TEXT NOT NULL
)`;

type IdentityRow = { account_id: string; project_id: string; project_name: string };

/** The identity this object's storage holds, or null for an object no Project was created in. */
export function readProjectIdentity(storage: DurableSqlStorage): ProjectIdentity | null {
  const tables = storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_identity'").toArray();
  if (tables.length === 0) return null;
  const row = storage.sql.exec<IdentityRow>('SELECT account_id, project_id, project_name FROM project_identity WHERE singleton_id = 1').toArray()[0];
  return row ? { accountId: row.account_id, projectId: row.project_id, projectName: row.project_name } : null;
}

/** Records the identity once; recording the same identity again does nothing, a different one is refused. */
export function recordProjectIdentity(storage: DurableSqlStorage, identity: ProjectIdentity): void {
  storage.transactionSync(() => {
    storage.sql.exec(PROJECT_IDENTITY_TABLE);
    const existing = readProjectIdentity(storage);
    if (existing) {
      if (sameIdentity(existing, identity)) return;
      throw projectIdentityConflict(existing, identity);
    }
    storage.sql.exec(
      'INSERT INTO project_identity (singleton_id, account_id, project_id, project_name) VALUES (1, ?, ?, ?)',
      identity.accountId, identity.projectId, identity.projectName,
    );
  });
}

function sameIdentity(left: ProjectIdentity, right: ProjectIdentity): boolean {
  return left.accountId === right.accountId && left.projectId === right.projectId && left.projectName === right.projectName;
}

function projectIdentityConflict(existing: ProjectIdentity, requested: ProjectIdentity): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_IDENTITY_CONFLICT',
    message: `This Project object already holds ${existing.projectName} (${existing.projectId}), not ${requested.projectName} (${requested.projectId}).`,
    suggestion: 'Create the Project in a new Project object.',
  });
}
