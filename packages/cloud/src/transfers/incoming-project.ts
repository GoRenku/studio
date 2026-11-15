import type { StructuredError } from '@gorenku/studio-diagnostics';
import {
  compareProjectSchemas,
  PROJECT_SCHEMA_TABLES,
  PROJECT_TRANSFER_EXCLUDED_FOLDERS,
  validateProjectFilePath,
  type ProjectRelativePath,
  type ProjectRowValue,
  type ProjectSchemaStamp,
  type ProjectSummary,
  type ProjectTableRows,
  type ProjectTransferEntry,
  type ProjectTransferFinished,
  type ProjectTransferStaged,
  type TransferBlob,
  type TransferUpload,
} from '@gorenku/studio-core/server';
import type { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import { projectDatabaseExists } from '../database/bundled-project-migrations.js';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { writeProjectDatabaseTemplate, type ProjectDatabaseTemplate, type ProjectTemplateTable } from '../database/project-database-template.js';
import { listAllObjects } from '../files/bucket-listing.js';
import type { IndexedProjectEntry } from '../files/cloud-project-file-store.js';
import { FRONT_DOOR_UPLOAD_LIMIT_BYTES, PENDING_UPLOAD_LIFETIME_MS, UPLOAD_LIMIT_BYTES } from '../files/pending-uploads.js';
import { presignBlobPut } from '../files/presigned-blob-put.js';
import { projectBlobPrefix } from '../files/project-blob-keys.js';
import { LINK_LIFETIME_MS, linkUrl, signLink } from '../links/link-tokens.js';
import type { UploadLinkEnv } from '../project-object/project-uploads.js';
import type { ProjectIdentity } from '../project-object/project-identity.js';
import {
  projectTransferBlobsMissing,
  projectTransferInvalid,
  projectTransferNotFound,
  projectTransferRowsInvalid,
  projectTransferSchemaMismatch,
} from './transfer-errors.js';

/** An upload that did not finish holds its name this long after its last request, as long as an upload link's bytes are waited for. */
export const UNFINISHED_TRANSFER_LIFETIME_MS = PENDING_UPLOAD_LIFETIME_MS;

/**
 * Staging for a Project on its way in, in its ProjectObject's SQLite, beside
 * the file index: the file contents it brings by SHA-256 with their blob keys,
 * its table rows in the order they came, its file index entries, and when
 * the transfer's last request came.
 */
const STAGING_TABLES = [
  `CREATE TABLE IF NOT EXISTS transfer_blob (
    sha256 TEXT PRIMARY KEY,
    size INTEGER NOT NULL,
    blob_key TEXT UNIQUE NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transfer_row (
    position INTEGER PRIMARY KEY,
    table_name TEXT NOT NULL,
    row_json TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transfer_entry (
    path TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('file', 'folder')),
    sha256 TEXT,
    size INTEGER,
    modified_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transfer_request (
    singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
    last_ms INTEGER NOT NULL
  )`,
];
const STAGING_TABLE_NAMES = ['transfer_blob', 'transfer_row', 'transfer_entry', 'transfer_request'];
const SHA256 = /^[0-9a-f]{64}$/;
/** Staged rows are read back this many at a time. */
const STAGED_ROWS_PER_READ = 500;

type BlobRow = { sha256: string; size: number; blob_key: string };
type EntryRow = { path: string; kind: 'file' | 'folder'; sha256: string | null; size: number | null; modified_ms: number };

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function schemaRefusal(local: ProjectSchemaStamp, cloud: ProjectSchemaStamp): StructuredError | null {
  const comparison = compareProjectSchemas(local, cloud);
  if (comparison === 'same') return null;
  if (comparison === 'older') {
    return projectTransferSchemaMismatch(
      `This computer's Renku keeps Projects at schema generation ${local.generation}; Renku Cloud keeps them at ${cloud.generation}.`,
      'Update Renku on this computer with renku update, then run renku cloud upload again; it brings the Project to the new schema first.',
    );
  }
  if (comparison === 'newer') {
    return projectTransferSchemaMismatch(
      `This computer's Renku keeps Projects at schema generation ${local.generation}, newer than Renku Cloud's ${cloud.generation}.`,
      'Renku Cloud has not been updated to this Renku yet. Run renku cloud upload again once it has.',
    );
  }
  return projectTransferSchemaMismatch(
    'This computer\'s Renku and Renku Cloud ran different Project migrations.',
    'Update Renku on this computer with renku update, then run renku cloud upload again.',
  );
}

function isExcludedPath(projectPath: string): boolean {
  return PROJECT_TRANSFER_EXCLUDED_FOLDERS.some((folder) => projectPath === folder || projectPath.startsWith(`${folder}/`));
}

function isRowValue(value: unknown): value is ProjectRowValue {
  return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * A Project that `renku cloud upload` sends into this new ProjectObject. The
 * start says which file contents are missing from storage, by SHA-256, and
 * links each one; a start again goes on with the contents already stored.
 * Rows and file index entries are staged, one transaction per batch; the
 * finish writes the bundled schema, every staged row and the file index in
 * one transaction with foreign keys checked at its end, then drops the
 * staging. Nothing of the Project is seen before the finish commits. A
 * transfer that has had no request for seven days is abandoned: the
 * object's alarm frees its name and deletes what it staged.
 */
export class IncomingProject {
  readonly #storage: DurableSqlStorage;
  readonly #bucket: R2Bucket;
  readonly #env: UploadLinkEnv;
  readonly #identity: ProjectIdentity;
  readonly #databaseHost: DurableProjectDatabaseHost;
  readonly #template: ProjectDatabaseTemplate;
  readonly #schema: ProjectSchemaStamp;
  readonly #scheduleExpiry: (atMs: number) => Promise<void>;

  constructor(input: {
    storage: DurableSqlStorage;
    bucket: R2Bucket;
    env: UploadLinkEnv;
    identity: ProjectIdentity;
    databaseHost: DurableProjectDatabaseHost;
    /** The bundled Project template, whose tables the rows must fit. */
    template: ProjectDatabaseTemplate;
    /** The schema of the bundled template. */
    schema: ProjectSchemaStamp;
    /** Sets the object's one alarm for work that is due then, unless an earlier one is set. */
    scheduleExpiry(atMs: number): Promise<void>;
  }) {
    this.#storage = input.storage;
    this.#bucket = input.bucket;
    this.#env = input.env;
    this.#identity = input.identity;
    this.#databaseHost = input.databaseHost;
    this.#template = input.template;
    this.#schema = input.schema;
    this.#scheduleExpiry = input.scheduleExpiry;
  }

  /** Whether the Project has arrived: its database is written. */
  hasArrived(): boolean {
    return projectDatabaseExists(this.#storage);
  }

  /** Whether a transfer that did not finish has had no request for seven days, so its name and staging go. */
  isAbandoned(now = Date.now()): boolean {
    const last = this.#lastRequestMs();
    return last !== null && !this.hasArrived() && last + UNFINISHED_TRANSFER_LIFETIME_MS <= now;
  }

  /** Sets the alarm for the day an unfinished transfer is abandoned, as when the object starts. */
  async scheduleAbandonment(): Promise<void> {
    const last = this.#lastRequestMs();
    if (last !== null && !this.hasArrived()) await this.#scheduleExpiry(last + UNFINISHED_TRANSFER_LIFETIME_MS);
  }

  /** Checks the schema, records the file contents the Project brings, and links each one storage lacks. */
  async start(input: { schema: ProjectSchemaStamp; blobs: TransferBlob[] }): Promise<{ uploads: TransferUpload[] }> {
    if (this.hasArrived()) throw projectTransferInvalid(`${this.#identity.projectName} has arrived already.`);
    if (!Array.isArray(input.schema?.migrations) || typeof input.schema.generation !== 'number') {
      throw projectTransferInvalid('The transfer does not say which schema its Project is at.');
    }
    const refusal = schemaRefusal(input.schema, this.#schema);
    if (refusal) throw refusal;
    if (!Array.isArray(input.blobs)) throw projectTransferInvalid('The transfer lists no file contents.');
    for (const blob of input.blobs) {
      if (!SHA256.test(blob?.sha256) || !Number.isSafeInteger(blob.size) || blob.size < 0 || blob.size > UPLOAD_LIMIT_BYTES) {
        throw projectTransferInvalid('Each file content needs a SHA-256 of 64 lowercase hex characters and a size of at most 5 GB.');
      }
    }
    const blobs = this.#storage.transactionSync(() => {
      for (const statement of STAGING_TABLES) this.#storage.sql.exec(statement);
      this.#recordRequest();
      // A start again sends its rows and entries again.
      this.#storage.sql.exec('DELETE FROM transfer_row');
      this.#storage.sql.exec('DELETE FROM transfer_entry');
      for (const blob of input.blobs) {
        this.#storage.sql.exec(
          `INSERT INTO transfer_blob (sha256, size, blob_key) VALUES (?, ?, ?)
           ON CONFLICT (sha256) DO UPDATE SET size = excluded.size`,
          blob.sha256, blob.size, `${projectBlobPrefix(this.#identity)}${crypto.randomUUID()}`,
        );
      }
      return this.#blobs();
    });
    await this.scheduleAbandonment();
    const stored = await this.#storedSizes();
    const sent = new Set(input.blobs.map((blob) => blob.sha256));
    const missing = blobs.filter((blob) => sent.has(blob.sha256) && stored.get(blob.blob_key) !== blob.size);
    const uploads: TransferUpload[] = [];
    for (const blob of missing) uploads.push(await this.#uploadLink(blob));
    return { uploads };
  }

  /** Stages one batch of a table's rows, in the order they came. */
  async stageRows(batch: ProjectTableRows): Promise<ProjectTransferStaged> {
    await this.#requestArrived();
    const table = this.#templateTable(batch?.table);
    const columns = this.#columnOrder(table, batch.columns);
    if (!Array.isArray(batch.rows)) throw projectTransferInvalid(`The rows of ${table.name} are not a list.`);
    this.#storage.transactionSync(() => {
      for (const row of batch.rows) {
        if (!Array.isArray(row) || row.length !== columns.length || !row.every(isRowValue)) {
          throw projectTransferInvalid(`A row of ${table.name} does not have one text, number or null value for each of its ${columns.length} columns.`);
        }
        const ordered = table.columns.map((column) => row[columns.indexOf(column)] ?? null);
        this.#storage.sql.exec('INSERT INTO transfer_row (table_name, row_json) VALUES (?, ?)', table.name, JSON.stringify(ordered));
      }
    });
    return { staged: batch.rows.length };
  }

  /** Stages one batch of the Project's file index; each file names a content the start listed. */
  async stageEntries(entries: ProjectTransferEntry[]): Promise<ProjectTransferStaged> {
    await this.#requestArrived();
    if (!Array.isArray(entries)) throw projectTransferInvalid('The file index entries are not a list.');
    this.#storage.transactionSync(() => {
      for (const entry of entries) {
        const path = this.#entryPath(entry);
        if (this.#storage.sql.exec('SELECT 1 FROM transfer_entry WHERE path = ?', path).toArray().length > 0) {
          throw projectTransferInvalid(`${path} is in the file index twice.`);
        }
        if (entry.kind === 'folder') {
          this.#storage.sql.exec("INSERT INTO transfer_entry (path, kind, modified_ms) VALUES (?, 'folder', ?)", path, entry.modifiedMs);
          continue;
        }
        const blob = this.#storage.sql.exec<BlobRow>('SELECT * FROM transfer_blob WHERE sha256 = ?', entry.sha256).toArray()[0];
        if (!blob || blob.size !== entry.size) throw projectTransferInvalid(`${path} names a file content the transfer's start did not list.`);
        this.#storage.sql.exec(
          "INSERT INTO transfer_entry (path, kind, sha256, size, modified_ms) VALUES (?, 'file', ?, ?, ?)",
          path, entry.sha256, entry.size, entry.modifiedMs,
        );
      }
    });
    return { staged: entries.length };
  }

  /**
   * Writes the Project: the bundled schema and its migration rows, every
   * staged row, the file index; foreign keys are checked before the commit.
   * File contents nothing names are deleted. Answers the library summary.
   */
  async finish(): Promise<{ summary: ProjectSummary; report: Omit<ProjectTransferFinished, 'projectName'> }> {
    await this.#requestArrived();
    const entries = this.#storage.sql.exec<EntryRow>('SELECT * FROM transfer_entry ORDER BY path').toArray();
    const keyOf = new Map(this.#blobs().map((blob) => [blob.sha256, blob]));
    const stored = await this.#storedSizes();
    const files = entries.filter((entry) => entry.kind === 'file');
    const missing = files.filter((entry) => stored.get(keyOf.get(entry.sha256!)!.blob_key) !== entry.size).length;
    if (missing > 0) throw projectTransferBlobsMissing(missing);
    const named = new Set(files.map((entry) => keyOf.get(entry.sha256!)!.blob_key));
    const unnamed = [...keyOf.values()].map((blob) => blob.blob_key).filter((key) => stored.has(key) && !named.has(key));
    let rows = 0;
    await this.#databaseHost.createProjectFromRows((storage) => {
      writeProjectDatabaseTemplate(storage, this.#template);
      rows = this.#insertStagedRows(storage);
      this.#refuseForeignKeyViolations(storage);
      this.#databaseHost.files.indexNewProject(entries.map((entry) => this.#indexed(entry, keyOf)));
      for (const name of STAGING_TABLE_NAMES) storage.sql.exec(`DROP TABLE ${name}`);
    });
    if (unnamed.length > 0) await this.#bucket.delete(unnamed);
    const summary = this.#databaseHost.readLibrarySummary();
    if (!summary) throw projectTransferRowsInvalid(`${this.#identity.projectName} has no Project row.`);
    const tables = this.#template.tables.filter((table) => !PROJECT_SCHEMA_TABLES.includes(table.name)).length;
    return { summary, report: { tables, rows, files: files.length } };
  }

  #insertStagedRows(storage: DurableSqlStorage): number {
    const inserts = new Map(this.#template.tables.map((table) => [
      table.name,
      `INSERT INTO ${quoteIdentifier(table.name)} (${table.columns.map(quoteIdentifier).join(', ')}) VALUES (${table.columns.map(() => '?').join(', ')})`,
    ]));
    let rows = 0;
    for (let after = 0; ;) {
      const staged = storage.sql
        .exec<{ position: number; table_name: string; row_json: string }>('SELECT * FROM transfer_row WHERE position > ? ORDER BY position LIMIT ?', after, STAGED_ROWS_PER_READ)
        .toArray();
      for (const row of staged) {
        try {
          storage.sql.exec(inserts.get(row.table_name)!, ...(JSON.parse(row.row_json) as ProjectRowValue[]));
        } catch (error) {
          throw projectTransferRowsInvalid(`A row of ${row.table_name} was refused: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      rows += staged.length;
      if (staged.length < STAGED_ROWS_PER_READ) return rows;
      after = staged.at(-1)!.position;
    }
  }

  #refuseForeignKeyViolations(storage: DurableSqlStorage): void {
    const violations = storage.sql.exec<{ table: string; parent: string }>('PRAGMA foreign_key_check').toArray();
    if (violations.length === 0) return;
    const tables = [...new Set(violations.map((violation) => `${violation.table} → ${violation.parent}`))].join(', ');
    throw projectTransferRowsInvalid(`${violations.length} rows name rows that are not there (${tables}).`);
  }

  #indexed(entry: EntryRow, keyOf: ReadonlyMap<string, BlobRow>): IndexedProjectEntry {
    if (entry.kind === 'folder') return { kind: 'folder', path: entry.path, modifiedMs: entry.modified_ms };
    return { kind: 'file', path: entry.path, modifiedMs: entry.modified_ms, size: entry.size!, sha256: entry.sha256!, blobKey: keyOf.get(entry.sha256!)!.blob_key };
  }

  #templateTable(name: unknown): ProjectTemplateTable {
    const table = this.#template.tables.find((candidate) => candidate.name === name);
    if (!table || PROJECT_SCHEMA_TABLES.includes(table.name)) {
      throw projectTransferInvalid(`${String(name)} is not a table whose rows a Project brings; the schema tables travel with the start.`);
    }
    return table;
  }

  #columnOrder(table: ProjectTemplateTable, columns: unknown): string[] {
    const sent = Array.isArray(columns) ? columns : [];
    const same = sent.length === table.columns.length && new Set(sent).size === sent.length && sent.every((column) => table.columns.includes(column));
    if (!same) throw projectTransferInvalid(`The columns sent for ${table.name} are not its columns: ${table.columns.join(', ')}.`);
    return sent as string[];
  }

  #entryPath(entry: ProjectTransferEntry): string {
    const path = entry?.path;
    if (typeof path !== 'string' || path.endsWith('/') || !Number.isSafeInteger(entry.modifiedMs) || (entry.kind !== 'file' && entry.kind !== 'folder')) {
      throw projectTransferInvalid('Each file index entry needs a kind, a Project path and a time.');
    }
    validateProjectFilePath(path as ProjectRelativePath);
    if (isExcludedPath(path)) throw projectTransferInvalid(`${path} is in a folder a Project does not bring: ${PROJECT_TRANSFER_EXCLUDED_FOLDERS.join(', ')}.`);
    return path;
  }

  /** A step of a started transfer arrived: its time is kept, which holds the name seven days more. */
  async #requestArrived(): Promise<void> {
    if (this.#lastRequestMs() === null) throw projectTransferNotFound(this.#identity.projectName);
    this.#recordRequest();
    await this.scheduleAbandonment();
  }

  #recordRequest(): void {
    this.#storage.sql.exec(
      'INSERT INTO transfer_request (singleton_id, last_ms) VALUES (1, ?) ON CONFLICT (singleton_id) DO UPDATE SET last_ms = excluded.last_ms',
      Date.now(),
    );
  }

  /** When the transfer's last request came, or null when no transfer has started here. */
  #lastRequestMs(): number | null {
    if (this.#storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'transfer_request'").toArray().length === 0) return null;
    return this.#storage.sql.exec<{ last_ms: number }>('SELECT last_ms FROM transfer_request WHERE singleton_id = 1').toArray()[0]?.last_ms ?? null;
  }

  #blobs(): BlobRow[] {
    return this.#storage.sql.exec<BlobRow>('SELECT * FROM transfer_blob ORDER BY sha256').toArray();
  }

  /** The sizes of this Project's blobs in storage, by key: one listing of its prefix. */
  async #storedSizes(): Promise<Map<string, number>> {
    const { objects } = await listAllObjects(this.#bucket, { prefix: projectBlobPrefix(this.#identity) });
    return new Map(objects.map((object) => [object.key, object.size]));
  }

  /** Up to the front-door limit, a link of the front door's that hashes the bytes on their way; above it, a presigned R2 PUT signed with the SHA-256. */
  async #uploadLink(blob: BlobRow): Promise<TransferUpload> {
    if (blob.size <= FRONT_DOOR_UPLOAD_LIMIT_BYTES) {
      const { token, expiresAt } = await signLink(this.#env, {
        kind: 'transfer-blob', accountId: this.#identity.accountId, projectId: this.#identity.projectId, blobKey: blob.blob_key, sha256: blob.sha256, size: blob.size,
      });
      return { sha256: blob.sha256, size: blob.size, url: linkUrl(this.#env, 'transfer-blob', token), headers: {}, expiresAt };
    }
    return {
      sha256: blob.sha256,
      size: blob.size,
      url: await presignBlobPut(this.#env, blob.blob_key, blob.sha256),
      headers: { 'x-amz-content-sha256': blob.sha256 },
      expiresAt: new Date(Date.now() + LINK_LIFETIME_MS).toISOString(),
    };
  }
}
