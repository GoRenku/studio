/**
 * What `renku cloud upload` and `renku cloud download` exchange with Renku
 * Cloud's `/cloud/project-transfers` endpoints, as JSON. Upload:
 * `POST /cloud/project-transfers` (start), then
 * `POST /cloud/project-transfers/<name>/rows` per batch of table rows,
 * `POST /cloud/project-transfers/<name>/entries` per batch of the file index,
 * and `POST /cloud/project-transfers/<name>/finish`. Download:
 * `GET /cloud/project-transfers/<name>` (the manifest), then
 * `GET /cloud/project-transfers/<name>/rows?table=<table>&after=<rowid>` per page.
 */

/** A value of one column: Project databases hold text, numbers and null. */
export type ProjectRowValue = string | number | null;

/** The schema a Project database is at: its generation and the Drizzle Kit migrations it ran, in order. */
export interface ProjectSchemaStamp {
  generation: number;
  migrations: { hash: string; createdAt: ProjectRowValue }[];
}

/** One distinct file content of the Project, by its SHA-256. */
export interface TransferBlob {
  sha256: string;
  size: number;
}

/** Where one missing file content goes: a `PUT` of exactly its bytes to `url` with `headers`. */
export interface TransferUpload extends TransferBlob {
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface ProjectTransferStart {
  projectName: string;
  schema: ProjectSchemaStamp;
  blobs: TransferBlob[];
}

export interface ProjectTransferStarted {
  projectName: string;
  /** True when an earlier upload of this name did not finish and goes on. */
  resumed: boolean;
  /** The file contents Renku Cloud does not hold yet; the others are skipped. */
  uploads: TransferUpload[];
}

/** A batch of one table's rows, values in the order of `columns`. */
export interface ProjectTableRows {
  table: string;
  columns: string[];
  rows: ProjectRowValue[][];
}

/** One entry of the Project's file index: a folder, or a file with its content's SHA-256. */
export type ProjectTransferEntry =
  | { kind: 'folder'; path: string; modifiedMs: number }
  | { kind: 'file'; path: string; modifiedMs: number; size: number; sha256: string };

export interface ProjectTransferEntries {
  entries: ProjectTransferEntry[];
}

export interface ProjectTransferStaged {
  staged: number;
}

export interface ProjectTransferFinished {
  projectName: string;
  tables: number;
  rows: number;
  files: number;
}

/** A downloaded file entry also carries a one-hour download link. */
export type ProjectDownloadEntry =
  | { kind: 'folder'; path: string; modifiedMs: number }
  | { kind: 'file'; path: string; modifiedMs: number; size: number; sha256: string; url: string };

export interface ProjectDownloadManifest {
  projectName: string;
  schema: ProjectSchemaStamp;
  tables: { name: string; columns: string[]; rowCount: number }[];
  entries: ProjectDownloadEntry[];
}

/** One page of a table's rows, by rowid; `nextAfter` asks for the next page, null after the last. */
export interface ProjectRowsPage extends ProjectTableRows {
  nextAfter: number | null;
}

/** Tables whose rows describe the schema itself; they travel as the `ProjectSchemaStamp`, not as rows. */
export const PROJECT_SCHEMA_TABLES: readonly string[] = ['__drizzle_migrations', 'project_store_schema'];

/** Folders that stay where they are: the database lives in `.renku/` on a computer and in the Project's object in the cloud; `tmp/` is work in progress. */
export const PROJECT_TRANSFER_EXCLUDED_FOLDERS: readonly string[] = ['.renku', 'tmp'];

/**
 * How a Project database's schema compares with another side's: the same,
 * older (its migrations are a beginning of the other's), newer (the other's
 * are a beginning of its), or different migrations altogether.
 */
export type ProjectSchemaComparison = 'same' | 'older' | 'newer' | 'different';

export function compareProjectSchemas(stamp: ProjectSchemaStamp, other: ProjectSchemaStamp): ProjectSchemaComparison {
  const shared = Math.min(stamp.migrations.length, other.migrations.length);
  for (let index = 0; index < shared; index += 1) {
    if (stamp.migrations[index]!.hash !== other.migrations[index]!.hash) {
      return 'different';
    }
  }
  if (stamp.migrations.length === other.migrations.length) {
    return stamp.generation === other.generation ? 'same' : 'different';
  }
  return stamp.migrations.length < other.migrations.length ? 'older' : 'newer';
}
