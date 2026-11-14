import type { DurableSqlStorage } from '../database/durable-database-session.js';

/**
 * The file index in a ProjectObject's SQLite, beside Core's tables:
 * - `project_file`: one row per Project file and folder; every row's parent
 *   folder has a row. A file names an immutable blob by key and SHA-256.
 * - `released_blob`: blobs no row names any more, deleted once every
 *   restorable point in time is past their release.
 * - `pending_upload`: upload links issued whose bytes are not placed yet.
 */
const FILE_INDEX_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS project_file (
    path TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('file', 'folder')),
    blob_key TEXT,
    sha256 TEXT,
    size INTEGER NOT NULL,
    modified_ms INTEGER NOT NULL,
    content_type TEXT,
    CHECK (
      (kind = 'file' AND blob_key IS NOT NULL AND sha256 IS NOT NULL AND content_type IS NOT NULL)
      OR (kind = 'folder' AND blob_key IS NULL AND sha256 IS NULL AND content_type IS NULL AND size = 0)
    )
  )`,
  'CREATE INDEX IF NOT EXISTS project_file_blob_key ON project_file (blob_key)',
  `CREATE TABLE IF NOT EXISTS released_blob (
    blob_key TEXT PRIMARY KEY,
    released_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS pending_upload (
    upload_id TEXT PRIMARY KEY,
    blob_key TEXT NOT NULL,
    folder TEXT NOT NULL,
    file_name TEXT NOT NULL,
    size INTEGER NOT NULL,
    unpack INTEGER NOT NULL,
    sha256 TEXT,
    created_ms INTEGER NOT NULL
  )`,
];

/** Creates the file index tables that do not exist yet. */
export function createFileIndexTables(storage: DurableSqlStorage): void {
  storage.transactionSync(() => {
    for (const statement of FILE_INDEX_STATEMENTS) {
      storage.sql.exec(statement);
    }
  });
}
