import type { DeletedLibraryProject, ProjectLibrary, ProjectRelativePath } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { readGeneratedProjectDatabase } from '../testing/generated-project-database.js';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import type { AccountProjectLibrary } from './account-project-library.js';
import type { BundledProjectMigrations } from './bundled-project-migrations.js';
import { DurableProjectDatabaseHost } from './durable-project-database-host.js';

const at = (text: string) => text as ProjectRelativePath;
const projectName = 'urban-basilica';

function recordingLibrary(): AccountProjectLibrary & { deleted: string[] } {
  const deleted: string[] = [];
  return {
    deleted,
    listProjects: async (): Promise<ProjectLibrary> => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
    deleteProject: async (name: string): Promise<DeletedLibraryProject> => {
      deleted.push(name);
      return { projectFolder: `/renku-cloud/acct-a/${name}` };
    },
  };
}

/** The bundled migrations with one more, newer than the template. */
function withNewerMigration(migrations: BundledProjectMigrations, sql: string): BundledProjectMigrations {
  const last = migrations.journal.entries.at(-1)!;
  const idx = last.idx + 1;
  return {
    ...migrations,
    journal: { entries: [...migrations.journal.entries, { idx, when: last.when + 1_000, tag: `${idx}_cloud_test`, breakpoints: true }] },
    migrations: { ...migrations.migrations, [`m${String(idx).padStart(4, '0')}`]: sql },
  };
}

async function openHost(options: { storage?: DurableObjectStorage; migrations?: BundledProjectMigrations; library?: AccountProjectLibrary } = {}) {
  const generated = await readGeneratedProjectDatabase();
  const storage = options.storage ?? sqliteDurableStorage();
  const host = new DurableProjectDatabaseHost({
    storage,
    bucket: new MemoryBucket() as unknown as R2Bucket,
    accountId: 'acct-a',
    projectId: 'project_nave',
    projectName,
    projectTemplate: generated.template,
    migrations: options.migrations ?? generated.migrations,
    library: options.library ?? recordingLibrary(),
  });
  return { host, storage, migrations: generated.migrations };
}

function tableNames(storage: DurableObjectStorage): string[] {
  return storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").toArray().map((row) => row.name);
}

describe('the Durable Object database host of one ProjectObject', () => {
  it('readies an empty object, then starts its Project from the template', async () => {
    const { host, storage, migrations } = await openHost();
    await host.prepare();
    expect(tableNames(storage)).toEqual(['pending_upload', 'project_file', 'released_blob']);
    await expect(host.openProject({ projectName, lifetime: 'project' })).rejects.toMatchObject({ code: 'PROJECT_DATA020' });

    const created = await host.createProject({ projectName });
    expect(created).toMatchObject({ projectName, projectFolder: '/renku-cloud/acct-a/urban-basilica' });
    expect(created.session.databasePath).toBe('durable-object://acct-a/project_nave');
    expect(storage.sql.exec('SELECT generation FROM project_store_schema').one().generation).toBe(migrations.schemaGeneration);
    await expect(host.createProject({ projectName })).rejects.toMatchObject({ code: 'PROJECT_DATA024' });

    await host.prepare();
    const opened = await host.openProject({ projectName, lifetime: 'operation' });
    expect(opened.session).toBe(created.session);
    opened.session.close();
    await expect(host.openProject({ projectName, lifetime: 'operation' })).resolves.toMatchObject({ projectName });
  });

  it('serves only its own Project, and only once prepared', async () => {
    const { host } = await openHost();
    await expect(host.openProject({ projectName, lifetime: 'project' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_DATABASE_UNPREPARED' });
    await host.prepare();
    await expect(host.openProject({ projectName: 'other-film', lifetime: 'project' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_OBJECT_MISMATCH' });
    await expect(host.createProject({ projectName: 'other-film' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_OBJECT_MISMATCH' });
  });

  it('tells the file store when Core is inside a transaction, and rolls file metadata back with it', async () => {
    const { host } = await openHost();
    await host.prepare();
    const { session, files } = await host.createProject({ projectName });
    await files.writeText(at('screenplay/draft.md'), 'draft');
    expect(session.inTransaction()).toBe(false);

    let contentRead: Promise<string> | undefined;
    expect(() => session.db.transaction(() => {
      expect(session.inTransaction()).toBe(true);
      session.db.transaction(() => expect(session.inTransaction()).toBe(true));
      contentRead = files.readText(at('screenplay/draft.md'));
      files.remove(at('screenplay/draft.md'), { recursive: false });
      expect(files.exists(at('screenplay/draft.md'))).toBe(false);
      throw new Error('refused');
    })).toThrow('refused');

    await expect(contentRead).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION' });
    expect(session.inTransaction()).toBe(false);
    expect(await files.readText(at('screenplay/draft.md'))).toBe('draft');
  });

  it('applies bundled migrations newer than the database\'s record when it prepares', async () => {
    const { host, storage, migrations } = await openHost();
    await host.prepare();
    await host.createProject({ projectName });
    const newer = withNewerMigration(migrations, "CREATE TABLE cloud_test_note (id TEXT PRIMARY KEY);\n--> statement-breakpoint\nINSERT INTO cloud_test_note VALUES ('one');");

    const restarted = (await openHost({ storage, migrations: newer })).host;
    await restarted.prepare();
    expect(storage.sql.exec('SELECT id FROM cloud_test_note').toArray()).toEqual([{ id: 'one' }]);
    expect(storage.sql.exec('SELECT count(*) AS applied FROM __drizzle_migrations').one().applied).toBe(newer.journal.entries.length);

    await expect(restarted.migrateProject({ projectName })).resolves.toEqual({
      projectFolder: '/renku-cloud/acct-a/urban-basilica',
      databasePath: 'durable-object://acct-a/project_nave',
      preMigrationBackup: null,
    });
    expect(storage.sql.exec('SELECT count(*) AS applied FROM __drizzle_migrations').one().applied).toBe(newer.journal.entries.length);
  });

  it('rolls back a migration Durable Object SQLite refuses, and says which and why', async () => {
    const { host, storage, migrations } = await openHost();
    await host.prepare();
    await host.createProject({ projectName });
    const refused = withNewerMigration(migrations, 'CREATE TABLE cloud_test_part (id TEXT);\n--> statement-breakpoint\nCREATE TEMP TABLE cloud_test_scratch (id TEXT);');
    const tag = refused.journal.entries.at(-1)!.tag;

    const restarted = (await openHost({ storage, migrations: refused })).host;
    await expect(restarted.prepare()).rejects.toMatchObject({ code: 'PROJECT_DATA042', message: expect.stringMatching(new RegExp(`migration ${tag} failed .*SQLITE_AUTH`)) });
    expect(tableNames(storage)).not.toContain('cloud_test_part');
    expect(storage.sql.exec('SELECT count(*) AS applied FROM __drizzle_migrations').one().applied).toBe(migrations.journal.entries.length);
  });

  it('refuses a database written by newer migrations than it bundles', async () => {
    const { host, storage } = await openHost();
    await host.prepare();
    await host.createProject({ projectName });
    storage.sql.exec('UPDATE project_store_schema SET generation = generation + 1');

    const restarted = (await openHost({ storage })).host;
    await expect(restarted.prepare()).rejects.toMatchObject({ code: 'PROJECT_DATA044', message: expect.stringMatching(/newer version of Renku/) });
    await expect(restarted.openProject({ projectName, lifetime: 'project' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_DATABASE_UNPREPARED' });
  });

  it('lists and deletes Projects through the account\'s library', async () => {
    const library = recordingLibrary();
    const { host } = await openHost({ library });
    await expect(host.listProjects()).resolves.toEqual({ storageRoot: '/renku-cloud/acct-a', projects: [] });
    await expect(host.deleteProject({ projectName })).resolves.toEqual({ projectFolder: '/renku-cloud/acct-a/urban-basilica' });
    expect(library.deleted).toEqual([projectName]);
  });
});
