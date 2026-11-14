import type { ProjectRowValue, ProjectSchemaStamp } from '@gorenku/studio-core/server';
import { projectDatabaseSchemaGenerationMissing } from './database-host-errors.js';
import type { DurableSqlStorage } from './durable-database-session.js';
import type { ProjectDatabaseTemplate } from './project-database-template.js';

/** The schema the cloud runs: the bundled template's migration rows and the bundled generation. */
export function bundledSchemaStamp(template: ProjectDatabaseTemplate, generation: number): ProjectSchemaStamp {
  const migrations = template.tables.find((table) => table.name === '__drizzle_migrations');
  const hash = migrations?.columns.indexOf('hash') ?? -1;
  const createdAt = migrations?.columns.indexOf('created_at') ?? -1;
  return {
    generation,
    migrations: (migrations?.rows ?? []).map((row) => ({ hash: String(row[hash]), createdAt: row[createdAt] ?? null })),
  };
}

/** The schema this ProjectObject's database is at, from its own migration rows. */
export function readSchemaStamp(storage: DurableSqlStorage, databasePath: string): ProjectSchemaStamp {
  const migrations = storage.sql
    .exec<{ hash: string; created_at: ProjectRowValue }>('SELECT hash, created_at FROM __drizzle_migrations ORDER BY rowid')
    .toArray()
    .map((row) => ({ hash: row.hash, createdAt: row.created_at }));
  const generation = storage.sql.exec<{ generation: number }>('SELECT generation FROM project_store_schema WHERE singleton_id = 1').toArray()[0]?.generation;
  if (typeof generation !== 'number') throw projectDatabaseSchemaGenerationMissing(databasePath);
  return { generation, migrations };
}
