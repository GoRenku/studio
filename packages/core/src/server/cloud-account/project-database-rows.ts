import { StructuredError } from '@gorenku/studio-diagnostics';
import { sql, type SQL } from 'drizzle-orm';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import {
  PROJECT_SCHEMA_TABLES,
  type ProjectRowValue,
  type ProjectSchemaStamp,
  type ProjectTableRows,
} from './project-transfer-protocol.js';

/** A table whose rows a Project brings, with its columns in their order. */
export interface ProjectDataTable {
  name: string;
  columns: string[];
}

function valueUnsupported(table: string, column: string): StructuredError {
  return new StructuredError({
    code: 'CORE_CLOUD_TRANSFER_VALUE_UNSUPPORTED',
    message: `${table}.${column} holds a binary value; Project databases move as text, numbers and null.`,
    suggestion: 'Check the Project with renku info show; a binary value means the database was changed outside Renku.',
  });
}

function transferRowsRefused(message: string): StructuredError {
  return new StructuredError({
    code: 'CORE_CLOUD_TRANSFER_ROWS_INVALID',
    message,
    suggestion: 'Nothing was kept. Run renku cloud download again.',
  });
}

/** The schema a Project database is at: its project store schema generation and its Drizzle Kit migration rows, in order. */
export function readProjectSchemaStamp(session: DatabaseSession): ProjectSchemaStamp {
  const migrations = session.db
    .all<{ hash: string; created_at: ProjectRowValue }>(sql.raw('SELECT hash, created_at FROM __drizzle_migrations ORDER BY rowid'))
    .map((row) => ({ hash: row.hash, createdAt: row.created_at }));
  const generation = session.db.all<{ generation: number }>(sql.raw('SELECT generation FROM project_store_schema WHERE singleton_id = 1'))[0]?.generation;
  if (typeof generation !== 'number') {
    throw new StructuredError({ code: 'PROJECT_DATA044', message: `Project database has no valid project store schema generation row: ${session.databasePath}.` });
  }
  return { generation, migrations };
}

/** The Project's tables apart from SQLite's own and the schema tables, by name, each with its columns. */
export function listProjectDataTables(session: DatabaseSession): ProjectDataTable[] {
  const names = session.db
    .all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name"))
    .map((row) => row.name)
    .filter((name) => !PROJECT_SCHEMA_TABLES.includes(name));
  return names.map((name) => ({
    name,
    columns: session.db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${name}) ORDER BY cid`).map((column) => column.name),
  }));
}

/**
 * The table's rows in rowid order, in batches of at most `maxRows` rows or
 * about `maxCharacters` characters of values, each value in the order of the
 * table's columns.
 */
export function* readProjectRowBatches(
  session: DatabaseSession,
  table: ProjectDataTable,
  limits: { maxRows: number; maxCharacters: number }
): Generator<ProjectTableRows> {
  const columns = sql.join(table.columns.map((column) => sql.identifier(column)), sql`, `);
  let after = 0;
  for (;;) {
    const page = session.db.all<Record<string, unknown>>(
      sql`SELECT rowid AS transfer_rowid, ${columns} FROM ${sql.identifier(table.name)} WHERE rowid > ${after} ORDER BY rowid LIMIT ${limits.maxRows}`
    );
    let rows: ProjectRowValue[][] = [];
    let characters = 0;
    for (const row of page) {
      const values = table.columns.map((column) => transferValue(table.name, column, row[column]));
      rows.push(values);
      characters += JSON.stringify(values).length;
      after = row.transfer_rowid as number;
      if (characters >= limits.maxCharacters) {
        yield { table: table.name, columns: table.columns, rows };
        rows = [];
        characters = 0;
      }
    }
    if (rows.length > 0) {
      yield { table: table.name, columns: table.columns, rows };
    }
    if (page.length < limits.maxRows) {
      return;
    }
  }
}

function transferValue(table: string, column: string, value: unknown): ProjectRowValue {
  if (value === null || typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  throw valueUnsupported(table, column);
}

/**
 * Inserts rows into a Project database at the same schema, in one
 * transaction whose foreign keys are checked at its end; a row that names a
 * row that is not there refuses the whole transfer.
 */
export function insertProjectRows(session: DatabaseSession, batches: readonly ProjectTableRows[]): number {
  return session.db.transaction((transaction) => {
    transaction.run(sql.raw('PRAGMA defer_foreign_keys = ON'));
    let inserted = 0;
    for (const batch of batches) {
      const into = sql`INSERT INTO ${sql.identifier(batch.table)} (${sql.join(batch.columns.map((column) => sql.identifier(column)), sql`, `)})`;
      for (const row of batch.rows) {
        const values: SQL = sql.join(row.map((value) => sql`${value}`), sql`, `);
        transaction.run(sql`${into} VALUES (${values})`);
        inserted += 1;
      }
    }
    const violations = transaction.all<{ table: string; parent: string }>(sql.raw('PRAGMA foreign_key_check'));
    if (violations.length > 0) {
      const tables = [...new Set(violations.map((violation) => `${violation.table} → ${violation.parent}`))].join(', ');
      throw transferRowsRefused(`${violations.length} downloaded rows name rows that are not there (${tables}).`);
    }
    return inserted;
  });
}
