// What Durable Object SQLite refuses of the SQL local SQLite accepts, and which of Core's Drizzle
// Kit migrations a cloud Project database can still need. The refusals were measured on
// Cloudflare (plan 0261, slice 0) and in Wrangler's local runtime. This module imports nothing,
// so scripts/generate-project-database.mjs loads it with Node's type stripping; the Node
// stand-in for Durable Object storage (src/testing/sqlite-durable-storage.ts) refuses the same
// statements. Durable Object SQLite's compound-SELECT limit (5 terms in Wrangler's local
// runtime) is not here: only running the migrations in a Durable Object tells, which the local
// end-to-end check does (scripts/durable-migration-check-worker.ts).

/** A statement Durable Object SQLite refuses, and how to tell one. */
interface RefusedStatement {
  pattern: RegExp;
  statement: string;
}

export const DURABLE_SQLITE_REFUSED_STATEMENTS: readonly RefusedStatement[] = [
  { pattern: /\bPRAGMA\s+(?:\w+\.)?user_version\b/i, statement: 'PRAGMA user_version' },
  { pattern: /\bCREATE\s+TEMP(?:ORARY)?\s+(?:TABLE|VIEW|TRIGGER)\b/i, statement: 'a TEMP table, view or trigger' },
  {
    pattern: /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i,
    statement: 'a transaction statement (BEGIN, COMMIT, END, ROLLBACK, SAVEPOINT or RELEASE; use transactionSync)',
  },
];

/** What Durable Object SQLite refuses in this one statement, or null when it runs it. */
export function durableSqliteRefusal(statement: string): string | null {
  return DURABLE_SQLITE_REFUSED_STATEMENTS.find(({ pattern }) => pattern.test(statement))?.statement ?? null;
}

/** One of Core's migrations: its Drizzle Kit journal tag and its SQL. */
export interface CoreMigration {
  tag: string;
  sql: string;
}

/** A statement of a migration that Durable Object SQLite refuses, by migration file and statement number. */
export interface RefusedMigrationStatement {
  file: string;
  statementNumber: number;
  refusal: string;
}

/** Drizzle Kit separates a migration's statements with this line, and Drizzle's migrators run each one alone. */
const STATEMENT_BREAKPOINT = '--> statement-breakpoint';
const CREATES_SCHEMA_GENERATION_TABLE = /\bCREATE\s+TABLE\s+[`"]?project_store_schema[`"]?\s*\(/i;

/**
 * Core's migrations in journal order, split where the oldest cloud Project
 * database is: `history`, up to and including the migration that creates
 * `project_store_schema`, and `cloudRuns`, every migration after it, which a
 * ProjectObject applies when it starts. No cloud database is older: the
 * migrations before that one keep the schema generation in
 * `PRAGMA user_version`, which Durable Object SQLite refuses, and the cloud
 * never replays them.
 */
export function splitAtOldestCloudDatabase<T extends CoreMigration>(migrations: readonly T[]): { history: T[]; cloudRuns: T[] } {
  const oldest = migrations.findIndex((migration) => CREATES_SCHEMA_GENERATION_TABLE.test(migration.sql));
  if (oldest < 0) {
    throw new Error('CLOUD_PROJECT_MIGRATION_BASELINE_MISSING No migration of Core\'s creates project_store_schema, so Renku Cloud has no database to migrate from.');
  }
  return { history: migrations.slice(0, oldest + 1), cloudRuns: migrations.slice(oldest + 1) };
}

/** Every statement of these migrations that Durable Object SQLite refuses. */
export function refusedMigrationStatements(migrations: readonly CoreMigration[]): RefusedMigrationStatement[] {
  return migrations.flatMap((migration) => migration.sql.split(STATEMENT_BREAKPOINT).flatMap((statement, index) => {
    const refusal = durableSqliteRefusal(statement);
    return refusal ? [{ file: `drizzle/${migration.tag}.sql`, statementNumber: index + 1, refusal }] : [];
  }));
}

/**
 * Refuses Core's migrations when one a ProjectObject would apply holds a
 * statement Durable Object SQLite refuses, naming each migration file, so the
 * cloud build stops before deploy.
 */
export function assertCloudRunsMigrations(migrations: readonly CoreMigration[]): void {
  const refused = refusedMigrationStatements(splitAtOldestCloudDatabase(migrations).cloudRuns);
  if (refused.length === 0) return;
  const lines = refused.map((statement) => `- ${statement.file}, statement ${statement.statementNumber}: ${statement.refusal}`);
  throw new Error(`CLOUD_PROJECT_MIGRATION_REFUSED Durable Object SQLite refuses these statements of Core's migrations, which Renku Cloud applies to its Project databases. Write them another way (docs/architecture/reference/drizzle-migrations.md#migrations-in-renku-cloud):\n${lines.join('\n')}`);
}
