import type Database from 'better-sqlite3';
import { ProjectDataError } from '../../project-data-error.js';

/**
 * The project store schema generation a Project database is at, from its
 * `project_store_schema` row. Null when the database predates that table:
 * it is older than the generation that added it and needs migration.
 */
export function readProjectDatabaseSchemaGeneration(
  sqlite: Database.Database
): number | null {
  const table = sqlite
    .prepare(
      "select 1 from sqlite_master where type = 'table' and name = 'project_store_schema'"
    )
    .get();
  if (!table) {
    return null;
  }
  const row = sqlite
    .prepare('select generation from project_store_schema where singleton_id = 1')
    .get() as { generation: unknown } | undefined;
  if (!row || !Number.isInteger(row.generation)) {
    throw new ProjectDataError(
      'PROJECT_DATA044',
      `Project database has no valid project store schema generation row: ${sqlite.name}.`
    );
  }
  return row.generation as number;
}
