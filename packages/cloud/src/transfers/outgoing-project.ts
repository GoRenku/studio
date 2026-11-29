import {
  PROJECT_SCHEMA_TABLES,
  type ProjectDownloadEntry,
  type ProjectDownloadManifest,
  type ProjectRowsPage,
  type ProjectRowValue,
} from '@gorenku/studio-core/server';
import { projectDatabaseExists } from '../database/bundled-project-migrations.js';
import { projectDatabaseNotFound } from '../database/database-host-errors.js';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import type { ProjectDatabaseTemplate, ProjectTemplateTable } from '../database/project-database-template.js';
import { readSchemaStamp } from '../database/project-schema-stamp.js';
import type { CloudProjectFileStore } from '../files/cloud-project-file-store.js';
import type { ProjectFileLinks } from '../project-object/project-file-links.js';
import type { ProjectIdentity } from '../project-object/project-identity.js';
import { projectTransferInvalid } from './transfer-errors.js';

/** A page of rows is cut at this many rows, or once its values pass about this many characters. */
const ROWS_PER_PAGE = 500;
const PAGE_CHARACTERS = 2_000_000;

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/**
 * A Project that `renku cloud download` takes to a computer, from its
 * ProjectObject: the manifest names its schema, its tables with their columns
 * and row counts, and its file index with a one-hour download link for each
 * file (`tmp/` stays); the rows follow page by page, by rowid.
 */
export class OutgoingProject {
  readonly #storage: DurableSqlStorage;
  readonly #files: CloudProjectFileStore;
  readonly #fileLinks: ProjectFileLinks;
  readonly #identity: ProjectIdentity;
  readonly #template: ProjectDatabaseTemplate;
  readonly #databasePath: string;

  constructor(input: {
    storage: DurableSqlStorage;
    files: CloudProjectFileStore;
    fileLinks: ProjectFileLinks;
    identity: ProjectIdentity;
    /** The bundled template, whose tables the Project's database has. */
    template: ProjectDatabaseTemplate;
    databasePath: string;
  }) {
    this.#storage = input.storage;
    this.#files = input.files;
    this.#fileLinks = input.fileLinks;
    this.#identity = input.identity;
    this.#template = input.template;
    this.#databasePath = input.databasePath;
  }

  async manifest(): Promise<ProjectDownloadManifest> {
    this.#requireDatabase();
    const tables = this.#dataTables().map((table) => ({
      name: table.name,
      columns: table.columns,
      rowCount: this.#storage.sql.exec<{ count: number }>(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table.name)}`).one().count,
    }));
    const project = this.#files.storedProject();
    const entries: ProjectDownloadEntry[] = project.folders.map((folder) => ({ kind: 'folder', path: folder.path, modifiedMs: folder.modifiedMs }));
    for (const file of project.files) {
      const link = await this.#fileLinks.fileLink(file.path, 'download');
      entries.push({ kind: 'file', path: file.path, modifiedMs: file.modifiedMs, size: file.size, sha256: file.sha256, url: link.url });
    }
    entries.sort((left, right) => (left.path < right.path ? -1 : Number(left.path > right.path)));
    return { projectName: this.#identity.projectName, schema: readSchemaStamp(this.#storage, this.#databasePath), tables, entries };
  }

  /** The table's rows after `after` (a rowid), in rowid order, values in the order of its columns. */
  rows(tableName: string, after: number): ProjectRowsPage {
    this.#requireDatabase();
    const table = this.#dataTables().find((candidate) => candidate.name === tableName);
    if (!table) throw projectTransferInvalid(`${tableName} is not a table whose rows a Project takes; the schema tables travel with the manifest.`);
    if (!Number.isSafeInteger(after)) throw projectTransferInvalid('A page starts after a whole rowid.');
    const select = `SELECT rowid AS transfer_rowid, ${table.columns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(table.name)} WHERE rowid > ? ORDER BY rowid LIMIT ?`;
    const rows: ProjectRowValue[][] = [];
    let characters = 0;
    let last = after;
    for (const row of this.#storage.sql.exec<Record<string, ProjectRowValue>>(select, after, ROWS_PER_PAGE).toArray()) {
      const values = table.columns.map((column) => row[column] ?? null);
      rows.push(values);
      last = row.transfer_rowid as number;
      characters += JSON.stringify(values).length;
      if (characters >= PAGE_CHARACTERS) break;
    }
    const full = rows.length === ROWS_PER_PAGE || characters >= PAGE_CHARACTERS;
    return { table: table.name, columns: table.columns, rows, nextAfter: full ? last : null };
  }

  #dataTables(): ProjectTemplateTable[] {
    return this.#template.tables.filter((table) => !PROJECT_SCHEMA_TABLES.includes(table.name));
  }

  #requireDatabase(): void {
    if (!projectDatabaseExists(this.#storage)) throw projectDatabaseNotFound(this.#databasePath);
  }
}
