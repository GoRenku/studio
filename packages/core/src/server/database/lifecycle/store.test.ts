import { migrateProjectDatabase } from './migrator.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import {
  closeProjectStore,
  openProjectStore,
} from './store.js';
import { currentProjectStoreSchemaGeneration } from './project-store-schema-generation.js';

describe('openProjectStore', () => {
  it('keeps project-lifetime SQLite sessions open until explicitly closed', async () => {
    const projectFolder = await createProjectFolder();
    createCurrentProjectDatabase(projectFolder);

    const first = openProjectStore({
      projectFolder,
      create: false,
      lifetime: 'project',
    });
    const second = openProjectStore({
      projectFolder,
      create: false,
      lifetime: 'project',
    });

    expect(second).toBe(first);

    first.close();
    const afterCallerClose = openProjectStore({
      projectFolder,
      create: false,
      lifetime: 'project',
    });

    expect(afterCallerClose).toBe(first);

    closeProjectStore({ projectFolder });
    const afterOwnerClose = openProjectStore({
      projectFolder,
      create: false,
      lifetime: 'project',
    });

    expect(afterOwnerClose).not.toBe(first);
    closeProjectStore({ projectFolder });
  });

  it('rejects a database without Drizzle migration metadata', async () => {
    const projectFolder = await createProjectFolder();
    const setup = new Database(projectDatabasePath(projectFolder));
    setup.exec('create table project (id text primary key)');
    setup.close();

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
      })
    );
  });

  it('records the current generation in a fresh project database', async () => {
    const projectFolder = await createProjectFolder();
    createCurrentProjectDatabase(projectFolder);

    const sqlite = new Database(projectDatabasePath(projectFolder), { readonly: true });
    try {
      expect(sqlite.prepare('select * from project_store_schema').all()).toEqual([
        { singleton_id: 1, generation: currentProjectStoreSchemaGeneration() },
      ]);
    } finally {
      sqlite.close();
    }
    const session = openProjectStore({ projectFolder, create: false });
    session.close();
  });

  it('rejects a Drizzle database without a schema generation', async () => {
    const projectFolder = await createProjectFolder();
    createProjectDatabaseWithSchemaGeneration(projectFolder, null);

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
      })
    );
  });

  it('rejects a schema generation table without its row', async () => {
    const projectFolder = await createProjectFolder();
    createProjectDatabaseWithSchemaGeneration(projectFolder, 1);
    const setup = new Database(projectDatabasePath(projectFolder));
    setup.exec('delete from project_store_schema');
    setup.close();

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
        message: expect.stringContaining('no valid project store schema generation row'),
      })
    );
  });

  it('rejects a mismatched project store schema generation', async () => {
    const projectFolder = await createProjectFolder();
    createProjectDatabaseWithSchemaGeneration(projectFolder, 1);

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
      })
    );
  });

  it('tells the user to update Renku for a database saved by a newer Renku', async () => {
    const projectFolder = await createProjectFolder();
    createProjectDatabaseWithSchemaGeneration(projectFolder, currentProjectStoreSchemaGeneration() + 1);

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
        message: expect.stringContaining('saved by a newer version of Renku'),
        suggestion:
          'Update Renku with the update button in the Studio header, or run `renku update` in a terminal. Then open the project again.',
      })
    );
  });

  it('rejects corrupt SQLite files with a structured project data error', async () => {
    const projectFolder = await createProjectFolder();
    await fs.writeFile(projectDatabasePath(projectFolder), 'not sqlite', 'utf8');

    expect(() =>
      openProjectStore({
        projectFolder,
        create: false,
      })
    ).toThrow(
      expect.objectContaining({
        code: 'PROJECT_DATA044',
      })
    );
  });
});

async function createProjectFolder(): Promise<string> {
  const projectFolder = await fs.mkdtemp(
    path.join(os.tmpdir(), 'renku-project-store-')
  );
  await fs.mkdir(path.join(projectFolder, '.renku'));
  return projectFolder;
}

function projectDatabasePath(projectFolder: string): string {
  return path.join(projectFolder, '.renku', 'project.sqlite');
}

function createCurrentProjectDatabase(projectFolder: string): void {
  migrateProjectDatabase(projectDatabasePath(projectFolder));
}

function createProjectDatabaseWithSchemaGeneration(
  projectFolder: string,
  schemaGeneration: number | null
): void {
  const setup = new Database(projectDatabasePath(projectFolder));
  setup.exec(`
    create table __drizzle_migrations (
      id integer primary key,
      hash text not null,
      created_at numeric
    );
    insert into __drizzle_migrations (hash, created_at)
      values ('test', 1);
  `);
  if (schemaGeneration !== null) {
    setup.exec(`
      create table project_store_schema (
        singleton_id integer primary key not null,
        generation integer not null
      );
    `);
    setup
      .prepare('insert into project_store_schema (singleton_id, generation) values (1, ?)')
      .run(schemaGeneration);
  }
  setup.close();
}
