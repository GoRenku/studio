import { sql } from 'drizzle-orm';
import { check, integer, sqliteTable } from 'drizzle-orm/sqlite-core';

/**
 * The project-store schema generation this database is at. One row. A
 * migration that needs a new generation sets it; Core opens a Project only
 * when it matches the generation of the newest migration.
 */
export const projectStoreSchema = sqliteTable(
  'project_store_schema',
  {
    singletonId: integer('singleton_id').primaryKey(),
    generation: integer('generation').notNull(),
  },
  (table) => [
    check('project_store_schema_singleton_id_check', sql`${table.singletonId} = 1`),
  ]
);
