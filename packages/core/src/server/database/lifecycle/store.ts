import { channel } from 'node:diagnostics_channel';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { existsSync } from 'node:fs';
import { ProjectDataError } from '../../project-data-error.js';
import { projectUpgradeFailure } from './project-upgrade-errors.js';
import { resolveProjectDatabasePath } from '../../files/project-paths.js';
import {
  migrateProjectDatabase,
} from './migrator.js';
import { currentProjectStoreSchemaGeneration } from './project-store-schema-generation.js';
import { readProjectDatabaseSchemaGeneration } from './project-database-schema-generation.js';
import { UPDATE_RENKU_SUGGESTION } from './project-database-compatibility.js';
import { completeAssetFileBackfill } from './asset-file-backfill/index.js';
import { openProjectFileStore } from '../../project-files/open-project-file-store.js';
import type { ProjectDatabasePreMigrationBackupReport } from './project-database-backups.js';

/**
 * A Project database through Drizzle's synchronous SQLite API: better-sqlite3
 * in the local edition, Durable Object SQLite in the cloud edition. Core uses
 * only what both drivers return, so no driver-specific run result.
 */
export type ProjectDatabase = BaseSQLiteDatabase<'sync', unknown>;

export interface DatabaseSession {
  databasePath: string;
  db: ProjectDatabase;
  /** Whether a database transaction is open on this session right now. */
  inTransaction(): boolean;
  close(): void;
}

interface SqliteDatabaseSession extends DatabaseSession {
  sqlite: Database.Database;
}

type DatabaseSessionLifetime = 'operation' | 'project';

const DRIZZLE_MIGRATIONS_TABLE = '__drizzle_migrations';

const projectSessions = new Map<string, SqliteDatabaseSession>();

const performanceChannel = channel('renku.performance');

export function openProjectStore(input: {
  projectFolder: string;
  create: boolean;
  lifetime?: DatabaseSessionLifetime;
  autoMigrate?: boolean;
  preMigrationBackup?: ProjectDatabasePreMigrationBackupReport | null;
}): DatabaseSession {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'success';
  try {
    const databasePath = resolveProjectDatabasePath(input.projectFolder);
    if (!input.create && !existsSync(databasePath)) {
      throw new ProjectDataError(
        'PROJECT_DATA020',
        `Project database not found at ${databasePath}.`
      );
    }

    if (input.lifetime === 'project') {
      const existing = projectSessions.get(databasePath);
      if (existing) {
        try {
          assertProjectStoreSchema(existing.sqlite, databasePath);

        } catch {
          projectSessions.delete(databasePath);
          existing.sqlite.close();
        }
        if (projectSessions.has(databasePath)) {
          try {
            completeAssetFileBackfill({ session: existing, files: openProjectFileStore(input.projectFolder, existing) });
          } catch (error) {
            projectSessions.delete(databasePath);
            existing.sqlite.close();
            throw error;
          }
          return existing;
        }
      }
    }

    const opened = openSqliteWithCurrentSchema({
      databasePath,
      autoMigrate: input.autoMigrate ?? !input.create,
    });
    const sqlite = opened.sqlite;
    const db = drizzle(sqlite);

    const session: SqliteDatabaseSession = {
      databasePath,
      sqlite,
      db,
      inTransaction: () => sqlite.inTransaction,
      close:
        input.lifetime === 'project'
          ? () => {
              // Project-lifetime stores are owned by the Studio process.
            }
          : () => {
              sqlite.close();
            },
    };

    try {
      completeAssetFileBackfill({ session, files: openProjectFileStore(input.projectFolder, session),
        preMigrationBackup: opened.preMigrationBackup ?? input.preMigrationBackup });
    } catch (error) {
      sqlite.close();
      throw projectUpgradeFailure(error,
        opened.preMigrationBackup ?? input.preMigrationBackup, 'reference registration failed');
    }

    if (input.lifetime === 'project') {
      projectSessions.set(databasePath, session);
    }

    return session;
  } catch (error) {
    outcome = 'failure';
    throw error;
  } finally {
    if (started !== undefined) {
      performanceChannel.publish({ package: 'core', phase: 'database-open', durationMs: performance.now() - started, outcome });
    }
  }
}

function openSqliteWithCurrentSchema(input: {
  databasePath: string;
  autoMigrate: boolean;
}): { sqlite: Database.Database; preMigrationBackup?: ProjectDatabasePreMigrationBackupReport | null } {
  const sqlite = new Database(input.databasePath);
  try {
    sqlite.pragma('foreign_keys = ON');
    assertProjectStoreSchema(sqlite, input.databasePath);
    return { sqlite };
  } catch (error) {
    if (input.autoMigrate && canAutoMigrateProjectStore(sqlite)) {
      sqlite.close();
      const migration = migrateProjectDatabase(input.databasePath);
      const migrated = new Database(input.databasePath);
      try {
        migrated.pragma('foreign_keys = ON');
        assertProjectStoreSchema(migrated, input.databasePath);
        return { sqlite: migrated, preMigrationBackup: migration.preMigrationBackup };
      } catch (migrationError) {
        migrated.close();
        throw projectUpgradeFailure(migrationError, migration.preMigrationBackup, 'SQL ran; schema readiness failed');
      }
    }
    sqlite.close();
    throw error;
  }
}

export function closeProjectStore(input: { projectFolder: string }): void {
  const databasePath = resolveProjectDatabasePath(input.projectFolder);
  const session = projectSessions.get(databasePath);
  if (!session) {
    return;
  }
  projectSessions.delete(databasePath);
  session.sqlite.close();
}

function assertProjectStoreSchema(
  sqlite: Database.Database,
  databasePath: string
): void {
  const invalidSchema = (message: string, suggestion?: string) =>
    new ProjectDataError(
      'PROJECT_DATA044',
      `${message}: ${databasePath}.`,
      { suggestion }
    );

  try {
    const migrationRow = sqlite
      .prepare(
        `select 1 from ${DRIZZLE_MIGRATIONS_TABLE} limit 1`
      )
      .get();

    if (!migrationRow) {
      throw invalidSchema(
        'Project database has not been initialized with Renku Studio migrations'
      );
    }

    const schemaGeneration = readProjectDatabaseSchemaGeneration(sqlite);
    const currentGeneration = currentProjectStoreSchemaGeneration();
    if (schemaGeneration !== null && schemaGeneration > currentGeneration) {
      throw invalidSchema(
        `This project was saved by a newer version of Renku (database schema generation ${String(
          schemaGeneration
        )}; this Renku supports ${currentGeneration})`,
        `${UPDATE_RENKU_SUGGESTION} Then open the project again.`
      );
    }
    if (schemaGeneration !== currentGeneration) {
      throw invalidSchema(
        `Project database schema generation ${String(
          schemaGeneration ?? 'unknown'
        )} is not supported by this Renku Studio runtime; expected ${currentGeneration}`
      );
    }

    return;
  } catch (error) {
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw invalidSchema('Project database is not a valid Renku Studio database');
  }
}

function canAutoMigrateProjectStore(sqlite: Database.Database): boolean {
  try {
    const migrationRow = sqlite
      .prepare(`select 1 from ${DRIZZLE_MIGRATIONS_TABLE} limit 1`)
      .get();
    const projectRow = sqlite.prepare('select 1 from project limit 1').get();
    // A database without the generation table predates it, so it is older.
    const schemaGeneration = readProjectDatabaseSchemaGeneration(sqlite);
    const currentGeneration = currentProjectStoreSchemaGeneration();
    return Boolean(
      migrationRow &&
        projectRow &&
        (schemaGeneration === null ||
          (schemaGeneration > 0 && schemaGeneration < currentGeneration))
    );
  } catch {
    return false;
  }
}
