import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import type { DurableDatabaseSession, DurableSqlStorage } from './durable-database-session.js';
import {
  projectDatabaseMigrationFailed,
  projectDatabaseNewerThanRuntime,
  projectDatabaseSchemaGenerationMissing,
  projectDatabaseSchemaUnsupported,
} from './database-host-errors.js';

/**
 * Core's Drizzle Kit migrations as the cloud bundles them
 * (`generated/project-migrations.js`): the journal and each migration's SQL
 * keyed `m0000`, `m0001`, ..., as Drizzle's durable-sqlite migrator takes
 * them, and the project store schema generation they set.
 */
export interface BundledProjectMigrations {
  journal: { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };
  migrations: Record<string, string>;
  schemaGeneration: number;
}

/** Whether Core's schema is in this database: a Project was created or moved in. */
export function projectDatabaseExists(storage: DurableSqlStorage): boolean {
  return storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").toArray().length > 0;
}

/**
 * Brings an existing Project database to the bundled schema: refuses a
 * database written by newer migrations, applies the bundled migrations newer
 * than its `__drizzle_migrations` record in one transaction, then checks
 * that it is at the bundled schema generation. A failed statement rolls the
 * whole step back and names its migration.
 */
export async function migrateToBundledSchema(session: DurableDatabaseSession, bundled: BundledProjectMigrations): Promise<void> {
  const generation = readSchemaGeneration(session);
  if (generation !== null && generation > bundled.schemaGeneration) {
    throw projectDatabaseNewerThanRuntime(session.databasePath, generation, bundled.schemaGeneration);
  }
  const lastApplied = lastAppliedMigrationTime(session);
  // Drizzle's migrator answers a failed statement with a bare rollback error, so the failure is kept here.
  let failure: { query: string; error: unknown } | null = null;
  const recordingStorage = {
    sql: {
      exec: (query: string, ...bindings: unknown[]) => {
        try {
          return session.storage.sql.exec(query, ...bindings);
        } catch (error) {
          failure = { query, error };
          throw error;
        }
      },
    },
    transactionSync: <T>(closure: () => T): T => session.storage.transactionSync(closure),
  };
  try {
    await migrate(drizzle(recordingStorage as unknown as DurableObjectStorage), { journal: bundled.journal, migrations: bundled.migrations });
  } catch (error) {
    const failed = failure as { query: string; error: unknown } | null;
    throw projectDatabaseMigrationFailed(session.databasePath, failed?.error ?? error, failed ? pendingMigrationOf(bundled, lastApplied, failed.query) : null);
  }
  assertBundledSchema(session, bundled.schemaGeneration);
}

/** The time Drizzle recorded for the database's newest applied migration, or null before any. */
function lastAppliedMigrationTime(session: DurableDatabaseSession): number | null {
  if (!projectDatabaseExists(session.storage)) return null;
  const createdAt = session.storage.sql.exec('SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1').toArray()[0]?.created_at;
  return createdAt === undefined || createdAt === null ? null : Number(createdAt);
}

/** The tag of the first migration newer than the database that holds this statement, as Drizzle's migrator splits them. */
function pendingMigrationOf(bundled: BundledProjectMigrations, lastApplied: number | null, query: string): string | null {
  const pending = bundled.journal.entries.filter((entry) => lastApplied === null || entry.when > lastApplied);
  return pending.find((entry) => bundled.migrations[`m${String(entry.idx).padStart(4, '0')}`]?.split('--> statement-breakpoint').includes(query))?.tag ?? null;
}

/** Refuses a database that is not at the bundled schema generation. */
export function assertBundledSchema(session: DurableDatabaseSession, bundledGeneration: number): void {
  const generation = readSchemaGeneration(session);
  if (generation !== bundledGeneration) {
    throw projectDatabaseSchemaUnsupported(session.databasePath, generation, bundledGeneration);
  }
}

/** The generation in `project_store_schema`, or null when the database predates that table. */
function readSchemaGeneration(session: DurableDatabaseSession): number | null {
  const sql = session.storage.sql;
  if (sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'project_store_schema'").toArray().length === 0) {
    return null;
  }
  const generation = sql.exec('SELECT generation FROM project_store_schema WHERE singleton_id = 1').toArray()[0]?.generation;
  if (typeof generation !== 'number' || !Number.isInteger(generation)) {
    throw projectDatabaseSchemaGenerationMissing(session.databasePath);
  }
  return generation;
}
