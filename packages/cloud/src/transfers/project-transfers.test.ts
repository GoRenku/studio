import { createHash } from 'node:crypto';
import type {
  ProjectDownloadManifest,
  ProjectRowsPage,
  ProjectSchemaStamp,
  ProjectTransferStarted,
  TransferBlob,
} from '@gorenku/studio-core/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundledSchemaStamp } from '../database/project-schema-stamp.js';
import type { ProjectDatabaseTemplate } from '../database/project-database-template.js';
import { readGeneratedProjectDatabase } from '../testing/generated-project-database.js';
import { openTestCloud, type TestCloud } from '../testing/test-cloud.js';
import { createTestProjectDatabase } from '../testing/test-project-database.js';
import { UNFINISHED_TRANSFER_LIFETIME_MS } from './incoming-project.js';

const DAY_MS = 24 * 60 * 60_000;

const FILES: Record<string, string> = {
  'cast/ada.md': '# Ada\n\nThe harbor master.\n',
  'cast/ada-copy.md': '# Ada\n\nThe harbor master.\n',
  'locations/pier/notes.md': 'Fog at dawn.\n',
};

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** What renku cloud upload sends, made from a Project created with Core and a few files. */
async function localProject(projectName: string): Promise<{ database: ProjectDatabaseTemplate; schema: ProjectSchemaStamp; blobs: TransferBlob[] }> {
  const database = await createTestProjectDatabase(projectName, 'The Harbor');
  const { migrations, template } = await readGeneratedProjectDatabase();
  const blobs = [...new Map(Object.values(FILES).map((text) => [sha256(text), { sha256: sha256(text), size: Buffer.byteLength(text) }])).values()];
  return { database, schema: bundledSchemaStamp(template, migrations.schemaGeneration), blobs };
}

function transfers(cloud: TestCloud, token: string) {
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await cloud.fetch(`/cloud/project-transfers${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, json: await response.json() as Record<string, unknown> & { error?: { code: string; message: string; suggestion?: string } } };
  };
  return {
    start: (body: unknown) => call('POST', '', body),
    rows: (projectName: string, body: unknown) => call('POST', `/${projectName}/rows`, body),
    entries: (projectName: string, entries: unknown) => call('POST', `/${projectName}/entries`, { entries }),
    finish: (projectName: string) => call('POST', `/${projectName}/finish`),
    manifest: (projectName: string) => call('GET', `/${projectName}`),
    page: (projectName: string, table: string, after: number) => call('GET', `/${projectName}/rows?table=${encodeURIComponent(table)}&after=${after}`),
  };
}

async function sendBlobs(cloud: TestCloud, started: ProjectTransferStarted, onlyFirst = false): Promise<void> {
  for (const upload of onlyFirst ? started.uploads.slice(0, 1) : started.uploads) {
    const text = Object.values(FILES).find((candidate) => sha256(candidate) === upload.sha256)!;
    const sent = await cloud.fetch(upload.url, { method: 'PUT', body: text, headers: { ...upload.headers, 'Content-Length': String(Buffer.byteLength(text)) } });
    expect(sent.status).toBe(201);
  }
}

function entries() {
  return [
    { kind: 'folder', path: 'cast', modifiedMs: 1_700_000_000_000 },
    { kind: 'folder', path: 'empty-folder', modifiedMs: 1_700_000_000_001 },
    ...Object.entries(FILES).map(([path, text]) => ({ kind: 'file', path, modifiedMs: 1_700_000_000_002, size: Buffer.byteLength(text), sha256: sha256(text) })),
  ];
}

async function sendRows(api: ReturnType<typeof transfers>, projectName: string, database: ProjectDatabaseTemplate): Promise<void> {
  for (const table of database.tables.filter((candidate) => !['__drizzle_migrations', 'project_store_schema'].includes(candidate.name))) {
    if (table.rows.length === 0) continue;
    // Columns in another order than the cloud's, as a database migrated on a computer may have them.
    const columns = [...table.columns].reverse();
    const rows = table.rows.map((row) => columns.map((column) => row[table.columns.indexOf(column)] ?? null));
    expect((await api.rows(projectName, { table: table.name, columns, rows })).status).toBe(200);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('moving a Project into Renku Cloud and out again', () => {
  it('receives a Project from renku cloud upload, lists it once it arrives, and hands it back row for row and byte for byte', async () => {
    const cloud = await openTestCloud();
    const api = transfers(cloud, await cloud.agentToken());
    const local = await localProject('the-harbor');
    const browser = await cloud.browser();

    const started = await api.start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs });
    expect(started.status).toBe(200);
    const start = started.json as unknown as ProjectTransferStarted;
    expect(start).toMatchObject({ projectName: 'the-harbor', resumed: false });
    expect(start.uploads.map((upload) => upload.sha256).sort()).toEqual(local.blobs.map((blob) => blob.sha256).sort());
    await sendBlobs(cloud, start, true);

    // An interrupted upload runs again and sends only what is missing.
    const resumed = (await api.start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs })).json as unknown as ProjectTransferStarted;
    expect(resumed.resumed).toBe(true);
    expect(resumed.uploads).toHaveLength(local.blobs.length - 1);
    await sendBlobs(cloud, resumed);
    await sendRows(api, 'the-harbor', local.database);
    expect((await api.entries('the-harbor', entries())).json).toEqual({ staged: entries().length });
    const library = async () => ((await (await browser.fetch('/studio-api/projects')).json()) as { library: { projects: { projectName: string; title: string }[] } }).library.projects;
    expect(await library()).toEqual([]);

    const finished = await api.finish('the-harbor');
    expect(finished.status).toBe(200);
    expect(finished.json).toMatchObject({ projectName: 'the-harbor', files: 3 });
    expect(await library()).toMatchObject([{ projectName: 'the-harbor', title: 'The Harbor' }]);
    const shell = await (await browser.fetch('/studio-api/projects/the-harbor')).json() as { project: { project: { title: string } } };
    expect(shell.project.project.title).toBe('The Harbor');

    const manifest = (await api.manifest('the-harbor')).json as unknown as ProjectDownloadManifest;
    expect(manifest.schema).toEqual(local.schema);
    expect(manifest.entries.map((entry) => entry.path)).toEqual(['cast', 'cast/ada-copy.md', 'cast/ada.md', 'empty-folder', 'locations', 'locations/pier', 'locations/pier/notes.md']);
    for (const entry of manifest.entries) {
      if (entry.kind !== 'file') continue;
      expect(await (await cloud.fetch(entry.url)).text()).toBe(FILES[entry.path]);
    }
    for (const table of local.database.tables.filter((candidate) => !['__drizzle_migrations', 'project_store_schema'].includes(candidate.name))) {
      const page = (await api.page('the-harbor', table.name, 0)).json as unknown as ProjectRowsPage;
      expect(page.columns).toEqual(table.columns);
      expect(page.rows).toEqual(table.rows);
      expect(page.nextAfter).toBeNull();
    }
    expect([...cloud.bucket.objects.keys()].filter((key) => key.startsWith('accounts/'))).toHaveLength(local.blobs.length);
  });

  it('refuses a name the account has, before anything is sent, and an upload whose files did not all arrive', async () => {
    const cloud = await openTestCloud();
    const api = transfers(cloud, await cloud.agentToken());
    const local = await localProject('the-harbor');
    const browser = await cloud.browser();
    await browser.fetch('/studio-api/projects', { method: 'POST', body: JSON.stringify({ projectName: 'the-harbor', title: 'Harbor' }), headers: { 'Content-Type': 'application/json' } });
    const taken = await api.start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs });
    expect(taken.status).toBe(409);
    expect(taken.json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS');

    const started = (await api.start({ projectName: 'the-tide-mill', schema: local.schema, blobs: local.blobs })).json as unknown as ProjectTransferStarted;
    await sendBlobs(cloud, started, true);
    await sendRows(api, 'the-tide-mill', local.database);
    await api.entries('the-tide-mill', entries());
    const early = await api.finish('the-tide-mill');
    expect(early.status).toBe(409);
    expect(early.json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_BLOBS_MISSING');
    // Studio cannot take a name a transfer holds.
    const creation = await browser.fetch('/studio-api/projects', { method: 'POST', body: JSON.stringify({ projectName: 'the-tide-mill', title: 'Mill' }), headers: { 'Content-Type': 'application/json' } });
    expect(((await creation.json()) as { error: { code: string } }).error.code).toBe('CLOUD_PROJECT_TRANSFER_IN_PROGRESS');
  });

  it('refuses a Project at another schema and says which side to update, keeping no transfer', async () => {
    const cloud = await openTestCloud();
    const api = transfers(cloud, await cloud.agentToken());
    const local = await localProject('the-harbor');
    const older = { generation: local.schema.generation - 1, migrations: local.schema.migrations.slice(0, -1) };
    const refusedOlder = await api.start({ projectName: 'the-harbor', schema: older, blobs: local.blobs });
    expect(refusedOlder.status).toBe(409);
    expect(refusedOlder.json.error).toMatchObject({ code: 'CLOUD_PROJECT_TRANSFER_SCHEMA_MISMATCH', suggestion: expect.stringContaining('Update Renku on this computer') });
    const newer = { generation: local.schema.generation + 1, migrations: [...local.schema.migrations, { hash: 'f'.repeat(64), createdAt: 1 }] };
    const refusedNewer = await api.start({ projectName: 'the-harbor', schema: newer, blobs: local.blobs });
    expect(refusedNewer.json.error).toMatchObject({ code: 'CLOUD_PROJECT_TRANSFER_SCHEMA_MISMATCH', suggestion: expect.stringContaining('Renku Cloud has not been updated') });
    expect((await api.rows('the-harbor', { table: 'project', columns: [], rows: [] })).json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_NOT_FOUND');
  });

  it('holds an unfinished upload\'s name for seven days after its last request, then frees it and deletes what it staged', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-15T09:00:00.000Z') });
    const cloud = await openTestCloud();
    const local = await localProject('the-harbor');
    // A browser that signs in again, as the person does days later.
    const create = async () => await (await cloud.browser()).fetch('/studio-api/projects', { method: 'POST', body: JSON.stringify({ projectName: 'the-harbor', title: 'Harbor' }), headers: { 'Content-Type': 'application/json' } });
    const started = (await transfers(cloud, await cloud.agentToken()).start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs })).json as unknown as ProjectTransferStarted;
    await sendBlobs(cloud, started, true);
    const projectId = (await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).incomingProject('the-harbor') as { ok: true; value: string }).value;
    const objectName = `${cloud.accountId}/${projectId}`;
    const storage = cloud.projectObjects.storage(objectName);
    const staged = () => [...cloud.bucket.objects.keys()].filter((key) => key.startsWith(`accounts/${cloud.accountId}/projects/${projectId}/`));
    expect(staged()).toHaveLength(1);
    expect(await storage.getAlarm()).toBe(Date.now() + UNFINISHED_TRANSFER_LIFETIME_MS);

    // Six days later the upload goes on, which holds the name seven days from then.
    vi.setSystemTime(Date.now() + 6 * DAY_MS);
    await sendRows(transfers(cloud, await cloud.agentToken()), 'the-harbor', local.database);
    const lastRequest = Date.now();
    vi.setSystemTime(lastRequest + DAY_MS);
    await cloud.projectObjects.fireAlarm(objectName);
    expect(await storage.getAlarm()).toBe(lastRequest + UNFINISHED_TRANSFER_LIFETIME_MS);
    expect((await (await create()).json() as { error: { code: string } }).error.code).toBe('CLOUD_PROJECT_TRANSFER_IN_PROGRESS');

    vi.setSystemTime(lastRequest + UNFINISHED_TRANSFER_LIFETIME_MS);
    await cloud.projectObjects.fireAlarm(objectName);
    expect(staged()).toEqual([]);
    expect(storage.sql.exec("SELECT name FROM sqlite_master WHERE name LIKE 'transfer\\_%' ESCAPE '\\'").toArray()).toEqual([]);
    expect(await storage.getAlarm()).toBeNull();
    const api = transfers(cloud, await cloud.agentToken());
    expect((await api.rows('the-harbor', { table: 'project', columns: [], rows: [] })).json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_NOT_FOUND');
    // The name is free: a new upload starts from the beginning, in a new object.
    const again = (await api.start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs })).json as unknown as ProjectTransferStarted;
    expect(again).toMatchObject({ resumed: false });
    expect(again.uploads).toHaveLength(local.blobs.length);
  });

  it('refuses bytes that are not the content their link was made for, a table a Project does not have, and a file under tmp/', async () => {
    const cloud = await openTestCloud();
    const api = transfers(cloud, await cloud.agentToken());
    const local = await localProject('the-harbor');
    const started = (await api.start({ projectName: 'the-harbor', schema: local.schema, blobs: local.blobs })).json as unknown as ProjectTransferStarted;
    const upload = started.uploads[0]!;
    const wrong = 'x'.repeat(upload.size);
    const refused = await cloud.fetch(upload.url, { method: 'PUT', body: wrong, headers: { 'Content-Length': String(upload.size) } });
    expect(refused.status).toBe(400);
    expect([...cloud.bucket.objects.keys()].filter((key) => key.startsWith('accounts/'))).toEqual([]);
    expect((await api.rows('the-harbor', { table: '__drizzle_migrations', columns: ['id', 'hash', 'created_at'], rows: [] })).json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_INVALID');
    expect((await api.rows('the-harbor', { table: 'project_file', columns: [], rows: [] })).json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_INVALID');
    const tmp = await api.entries('the-harbor', [{ kind: 'file', path: 'tmp/answers/a.json', modifiedMs: 1, size: upload.size, sha256: upload.sha256 }]);
    expect(tmp.json.error!.code).toBe('CLOUD_PROJECT_TRANSFER_INVALID');
    const unsigned = await cloud.fetch('/cloud/project-transfers', { method: 'POST', body: '{}' });
    expect(unsigned.status).toBe(401);
  });
});
