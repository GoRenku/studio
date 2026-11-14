import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { openProjectStore } from './store.js';
import { currentProjectStoreSchemaGeneration } from './project-store-schema-generation.js';

const require = createRequire(import.meta.url);

describe('migration 0102 project store schema table', () => {
  let directory: string | undefined;
  afterEach(async () => {
    if (directory) {
      await fs.rm(directory, { recursive: true, force: true });
      directory = undefined;
    }
  });

  it('creates the one-row table at generation 82', async () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(await migrationSql());

      expect(sqlite.prepare('select * from project_store_schema').all()).toEqual([
        { singleton_id: 1, generation: 82 },
      ]);
      expect(() => sqlite.exec('insert into project_store_schema values (2, 82)'))
        .toThrow(/CHECK constraint failed/);
    } finally {
      sqlite.close();
    }
  });

  it('migrates an older Project without the table when it opens and records the current generation', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-project-store-schema-'));
    const projectFolder = path.join(directory, 'project');
    const databasePath = path.join(projectFolder, '.renku', 'project.sqlite');
    await createDatabaseBeforeMigration0102(directory, databasePath);
    const older = new Database(databasePath);
    try {
      older.exec(`insert into project (id, project_name, title, aspect_ratio, asset_file_backfill_version, created_at, updated_at)
        values ('project_a', 'project', 'Older Project', '16:9', 1, 'created', 'updated')`);
      expect(older.prepare("select name from sqlite_master where name = 'project_store_schema'").all()).toEqual([]);
    } finally {
      older.close();
    }

    const session = openProjectStore({ projectFolder, create: false });
    session.close();

    const migrated = new Database(databasePath, { readonly: true });
    try {
      expect(migrated.prepare('select * from project_store_schema').all()).toEqual([
        { singleton_id: 1, generation: currentProjectStoreSchemaGeneration() },
      ]);
      expect(migrated.prepare('select title from project').pluck().get()).toBe('Older Project');
    } finally {
      migrated.close();
    }
    const backups = await fs.readdir(path.join(projectFolder, '.renku', 'project-database-backups'));
    expect(backups).toEqual(expect.arrayContaining([
      expect.stringMatching(
        new RegExp(`^project-before-migration-from-generation-unknown-to-${currentProjectStoreSchemaGeneration()}-.*\\.sqlite$`)
      ),
    ]));
  }, 30000);
});

async function migrationSql(): Promise<string> {
  return (await fs.readFile(path.join(process.cwd(), 'drizzle', '0102_project_store_schema.sql'), 'utf8'))
    .replaceAll('--> statement-breakpoint', '');
}

async function createDatabaseBeforeMigration0102(directory: string, databasePath: string): Promise<void> {
  const migrations = path.join(directory, 'drizzle');
  await fs.mkdir(path.join(migrations, 'meta'), { recursive: true });
  await fs.mkdir(path.dirname(databasePath), { recursive: true });
  const journal = JSON.parse(await fs.readFile('drizzle/meta/_journal.json', 'utf8'));
  journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx < 102);
  for (const entry of journal.entries) {
    await fs.copyFile(`drizzle/${entry.tag}.sql`, path.join(migrations, `${entry.tag}.sql`));
  }
  await fs.writeFile(path.join(migrations, 'meta/_journal.json'), JSON.stringify(journal));
  const config = path.join(directory, 'migration.config.ts');
  await fs.writeFile(config, `export default ${JSON.stringify({ dialect: 'sqlite', out: migrations, dbCredentials: { url: databasePath } })}`);
  const result = spawnSync(process.execPath, [path.join(path.dirname(require.resolve('drizzle-kit')), 'bin.cjs'), 'migrate', '--config', config], { encoding: 'utf8' });
  expect(result.status, result.stderr + result.stdout).toBe(0);
}
