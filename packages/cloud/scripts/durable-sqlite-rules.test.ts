import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readCoreMigrations } from './core-migrations.js';
import { assertCloudRunsMigrations, durableSqliteRefusal, splitAtOldestCloudDatabase, type CoreMigration } from './durable-sqlite-rules.js';

const coreRoot = fileURLToPath(new URL('../node_modules/@gorenku/studio-core/', import.meta.url).href);

const OLD = { tag: '0001_old', sql: 'CREATE TABLE cast_member (id TEXT);\n--> statement-breakpoint\nPRAGMA user_version = 1;' };
const BASELINE = { tag: '0002_project_store_schema', sql: 'CREATE TABLE `project_store_schema` (`singleton_id` integer PRIMARY KEY NOT NULL, `generation` integer NOT NULL);\n--> statement-breakpoint\nINSERT INTO `project_store_schema` (`singleton_id`, `generation`) VALUES (1, 2);' };

function refusal(migrations: CoreMigration[]): string {
  try {
    assertCloudRunsMigrations(migrations);
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

describe('the migrations a cloud Project database runs', () => {
  it('splits Core\'s migrations at the one that creates project_store_schema, which the oldest cloud database has', () => {
    const later = { tag: '0003_scene_notes', sql: 'ALTER TABLE cast_member ADD COLUMN notes TEXT;' };
    expect(splitAtOldestCloudDatabase([OLD, BASELINE, later])).toEqual({ history: [OLD, BASELINE], cloudRuns: [later] });
    expect(() => splitAtOldestCloudDatabase([OLD])).toThrow(/CLOUD_PROJECT_MIGRATION_BASELINE_MISSING/);
  });

  it('refuses a migration after it that sets PRAGMA user_version, makes a TEMP table or runs BEGIN or SAVEPOINT, naming the migration file', () => {
    const pragma = { tag: '0003_generation_pragma', sql: 'ALTER TABLE cast_member ADD COLUMN notes TEXT;\n--> statement-breakpoint\nPRAGMA user_version = 3;' };
    const temporary = { tag: '0004_copy_aside', sql: 'CREATE TEMP TABLE cast_member_copy AS SELECT * FROM cast_member;' };
    const transaction = { tag: '0005_own_transaction', sql: 'BEGIN TRANSACTION;\n--> statement-breakpoint\nSAVEPOINT rebuild;' };

    const message = refusal([OLD, BASELINE, pragma, temporary, transaction]);
    expect(message).toMatch(/^CLOUD_PROJECT_MIGRATION_REFUSED /);
    expect(message).toContain('- drizzle/0003_generation_pragma.sql, statement 2: PRAGMA user_version');
    expect(message).toContain('- drizzle/0004_copy_aside.sql, statement 1: a TEMP table, view or trigger');
    expect(message).toContain('- drizzle/0005_own_transaction.sql, statement 1: a transaction statement');
    expect(message).toContain('- drizzle/0005_own_transaction.sql, statement 2: a transaction statement');
    // The history before the oldest cloud database is never replayed, so its PRAGMA user_version stays.
    expect(message).not.toContain('0001_old');
  });

  it('accepts a trigger body\'s BEGIN and END, which are not transaction statements', () => {
    expect(durableSqliteRefusal('CREATE TRIGGER cast_member_touch AFTER UPDATE ON cast_member BEGIN UPDATE cast_member SET notes = NULL; END;')).toBeNull();
    expect(refusal([OLD, BASELINE, { tag: '0003_trigger', sql: 'CREATE TRIGGER t AFTER INSERT ON cast_member BEGIN SELECT 1; END;' }])).toBe('');
  });

  it('passes Core\'s migrations as they are now, which the cloud build bundles', () => {
    const { migrations } = readCoreMigrations(coreRoot);
    expect(() => assertCloudRunsMigrations(migrations)).not.toThrow();
    expect(splitAtOldestCloudDatabase(migrations).history.at(-1)!.tag).toBe('0102_project_store_schema');
  });
});
