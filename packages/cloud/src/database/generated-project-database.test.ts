import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProjectDataService, projectStoreSchemaGenerationFromMigrations, runWithCoreHost } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createProjectObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { readGeneratedProductFiles } from '../testing/generated-product-files.js';
import { readGeneratedProjectDatabase } from '../testing/generated-project-database.js';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { NO_SAMPLE_FILM_PLACEMENT } from '../testing/sample-film-placements.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { DurableProjectDatabaseHost } from './durable-project-database-host.js';
import { writeProjectDatabaseTemplate } from './project-database-template.js';
import { noStudioConnections } from '../testing/no-studio-connections.js';

const coreDrizzleFolder = fileURLToPath(new URL('../../node_modules/@gorenku/studio-core/drizzle/', import.meta.url).href);

describe('the generated Project database bundle', () => {
  it('bundles Core\'s Drizzle Kit migrations as they are now, with their schema generation', async () => {
    const { migrations } = await readGeneratedProjectDatabase();
    const journal = JSON.parse(readFileSync(path.join(coreDrizzleFolder, 'meta', '_journal.json'), 'utf8')) as {
      entries: { idx: number; when: number; tag: string; breakpoints: boolean }[];
    };
    const migrationSqlByTag = Object.fromEntries(journal.entries.map((entry) => [entry.tag, readFileSync(path.join(coreDrizzleFolder, `${entry.tag}.sql`), 'utf8')]));

    expect(migrations.journal.entries).toEqual(journal.entries.map(({ idx, when, tag, breakpoints }) => ({ idx, when, tag, breakpoints })));
    expect(Object.keys(migrations.migrations)).toHaveLength(journal.entries.length);
    for (const entry of journal.entries) {
      expect(migrations.migrations[`m${String(entry.idx).padStart(4, '0')}`]).toBe(migrationSqlByTag[entry.tag]);
    }
    expect(migrations.schemaGeneration).toBe(projectStoreSchemaGenerationFromMigrations({ journal, migrationSqlByTag }));
  });

  it('makes the template at the newest migration and its schema generation', async () => {
    const { migrations, template } = await readGeneratedProjectDatabase();
    const applied = template.tables.find((table) => table.name === '__drizzle_migrations')!;
    const createdAt = applied.rows.map((row) => Number(row[applied.columns.indexOf('created_at')]));
    expect(createdAt).toHaveLength(migrations.journal.entries.length);
    expect(Math.max(...createdAt)).toBe(migrations.journal.entries.at(-1)!.when);
    const schema = template.tables.find((table) => table.name === 'project_store_schema')!;
    expect(schema.rows).toEqual([[1, migrations.schemaGeneration]]);
  });

  it('loads into Durable Object SQLite without a statement the cloud refuses', async () => {
    const { template } = await readGeneratedProjectDatabase();
    const storage = sqliteDurableStorage();
    storage.transactionSync(() => writeProjectDatabaseTemplate(storage, template));
    const tables = storage.sql.exec("SELECT count(*) AS tables FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").one().tables;
    expect(tables).toBe(template.tables.length);
    expect(storage.sql.exec('SELECT count(*) AS problems FROM pragma_foreign_key_check').one().problems).toBe(0);
  });

  it('starts a Project that Core creates and reads', async () => {
    const { migrations, template } = await readGeneratedProjectDatabase();
    const projects = new DurableProjectDatabaseHost({
      storage: sqliteDurableStorage(),
      bucket: new MemoryBucket() as unknown as R2Bucket,
      accountId: 'acct-a',
      projectId: 'project_nave',
      projectName: 'urban-basilica',
      projectTemplate: template,
      migrations,
      library: {
        listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
        deleteProject: async () => ({ projectFolder: '/renku-cloud/acct-a/urban-basilica' }),
      },
    });
    await projects.prepare();
    const accountState = new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a', sockets: noStudioConnections });
    const projectData = createProjectDataService();

    const productFiles = new BundledProductFileSource(await readGeneratedProductFiles());

    const { created, shell } = await runWithCoreHost(createProjectObjectCoreHost({ projects, accountState, productFiles, publicOrigin: 'https://renku.example', sampleFilm: NO_SAMPLE_FILM_PLACEMENT }), async () => {
      const report = await projectData.createMovieProject({ projectName: 'urban-basilica', title: 'Urban Basilica', logline: 'A church rises in the city.' });
      return { created: report, shell: await projectData.readProjectShell({ projectName: 'urban-basilica' }) };
    });

    expect(created).toMatchObject({ projectName: 'urban-basilica', projectPath: '/renku-cloud/acct-a/urban-basilica', databasePath: 'durable-object://acct-a/project_nave' });
    expect(shell.project).toMatchObject({ projectName: 'urban-basilica', title: 'Urban Basilica', logline: 'A church rises in the city.' });
    expect(shell.languages).toHaveLength(1);
  });
});
