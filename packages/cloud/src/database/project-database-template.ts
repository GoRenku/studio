import type { DurableSqlStorage } from './durable-database-session.js';

export type ProjectTemplateValue = string | number | null;

export interface ProjectTemplateTable {
  name: string;
  /** The table's CREATE TABLE statement, as SQLite recorded it. */
  createStatement: string;
  columns: string[];
  rows: ProjectTemplateValue[][];
}

/**
 * An empty Project database at the current schema (`generated/project-template.json`),
 * made by the cloud build with Core's local migrations: its tables with their
 * rows, such as `__drizzle_migrations` and `project_store_schema`, then the
 * indexes, triggers and views to create once the rows are in.
 */
export interface ProjectDatabaseTemplate {
  tables: ProjectTemplateTable[];
  finishingStatements: string[];
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Writes the template into an empty database; the caller holds the transaction. */
export function writeProjectDatabaseTemplate(storage: DurableSqlStorage, template: ProjectDatabaseTemplate): void {
  // Rows may reference rows of tables that come later; their foreign keys are checked at commit.
  storage.sql.exec('PRAGMA defer_foreign_keys = ON');
  for (const table of template.tables) {
    storage.sql.exec(table.createStatement);
  }
  for (const table of template.tables) {
    const insert = `INSERT INTO ${quoteIdentifier(table.name)} (${table.columns.map(quoteIdentifier).join(', ')}) VALUES (${table.columns.map(() => '?').join(', ')})`;
    for (const row of table.rows) {
      storage.sql.exec(insert, ...row);
    }
  }
  for (const statement of template.finishingStatements) {
    storage.sql.exec(statement);
  }
}
