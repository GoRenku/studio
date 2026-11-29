import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentCoreHost } from '../core-host/core-host.js';
import { createProjectDataService } from '../project-data-service.js';
import { writeConfig } from '../testing/project-data-fixtures.js';
import { writeCloudSession } from './cloud-session-store.js';
import { listProjectDataTables, readProjectRowBatches, readProjectSchemaStamp } from './project-database-rows.js';
import { downloadProjectFromRenkuCloud } from './project-download.js';
import type {
  ProjectDownloadEntry,
  ProjectSchemaStamp,
  ProjectTableRows,
  ProjectTransferEntry,
  ProjectTransferStart,
} from './project-transfer-protocol.js';
import { uploadProjectToRenkuCloud } from './project-upload.js';

const ORIGIN = 'https://cloud.renku.example';

/** A stand-in for Renku Cloud's transfer endpoints: it keeps one Project's rows, index and file contents, and hands them back. */
function fakeCloud() {
  const blobs = new Map<string, Uint8Array>();
  const rows: ProjectTableRows[] = [];
  const entries: ProjectTransferEntry[] = [];
  let schema: ProjectSchemaStamp | null = null;
  let arrived = false;
  const requests: { method: string; url: string; authorization: string | null }[] = [];
  const json = (value: unknown, status = 200) => Response.json(value, { status });
  const fetcher = (async (input: string | URL | Request, init: Parameters<typeof fetch>[1] = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    requests.push({ method, url: url.href, authorization: new Headers(init.headers).get('Authorization') });
    if (url.pathname.startsWith('/blobs/')) {
      if (method === 'PUT') {
        blobs.set(url.pathname.slice('/blobs/'.length), new Uint8Array(await new Response(init.body).arrayBuffer()));
        return json({}, 201);
      }
      return new Response(blobs.get(url.pathname.slice('/blobs/'.length)));
    }
    const step = `${method} ${url.pathname.replace('/cloud/project-transfers', '').replace(/^\/[^/]+/, '/<name>') || '/'}`;
    const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (step === 'POST /') {
      const start = body as unknown as ProjectTransferStart;
      schema = start.schema;
      return json({ projectName: start.projectName, resumed: false, uploads: start.blobs.filter((blob) => !blobs.has(blob.sha256)).map((blob) => ({ ...blob, url: `${ORIGIN}/blobs/${blob.sha256}`, headers: {}, expiresAt: '' })) });
    }
    if (step === 'POST /<name>/rows') {
      rows.push(body as unknown as ProjectTableRows);
      return json({ staged: (body.rows as unknown[]).length });
    }
    if (step === 'POST /<name>/entries') {
      entries.push(...(body.entries as ProjectTransferEntry[]));
      return json({ staged: (body.entries as unknown[]).length });
    }
    if (step === 'POST /<name>/finish') {
      arrived = true;
      return json({ projectName: 'the-harbor', tables: new Set(rows.map((batch) => batch.table)).size, rows: rows.reduce((sum, batch) => sum + batch.rows.length, 0), files: entries.filter((entry) => entry.kind === 'file').length });
    }
    if (step === 'GET /<name>' && arrived) {
      const tables = [...new Map(rows.map((batch) => [batch.table, batch.columns])).entries()].map(([name, columns]) => ({ name, columns, rowCount: 0 }));
      const downloadEntries: ProjectDownloadEntry[] = entries.map((entry) => (entry.kind === 'folder' ? entry : { ...entry, url: `${ORIGIN}/blobs/${entry.sha256}` }));
      return json({ projectName: 'the-harbor', schema, tables, entries: downloadEntries });
    }
    if (step === 'GET /<name>/rows') {
      const table = url.searchParams.get('table');
      const kept = rows.filter((batch) => batch.table === table);
      return json({ table, columns: kept[0]?.columns ?? [], rows: kept.flatMap((batch) => batch.rows), nextAfter: null });
    }
    return json({ error: { code: 'FRONT_DOOR_NOT_FOUND', message: `No ${step}.` } }, 404);
  }) as typeof fetch;
  return { fetcher, requests, blobs, rows, entries };
}

let work: string;
let homeDir: string;
let library: string;

async function signIn(home: string): Promise<void> {
  await writeCloudSession({ origin: ORIGIN, resource: `${ORIGIN}/mcp`, clientId: 'client', tokenEndpoint: `${ORIGIN}/token`, accessToken: 'access-1', refreshToken: null, expiresAt: Date.now() + 3_600_000 }, { homeDir: home });
}

async function writeProjectFile(projectPath: string, text: string): Promise<void> {
  const absolute = path.join(library, 'the-harbor', projectPath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, text);
}

async function treeOf(folder: string): Promise<Record<string, string>> {
  const tree: Record<string, string> = {};
  for (const entry of await fs.readdir(folder, { recursive: true, withFileTypes: true })) {
    const absolute = path.join(entry.parentPath, entry.name);
    const relative = path.relative(folder, absolute).split(path.sep).join('/');
    if (relative.startsWith('.renku')) {
      continue;
    }
    tree[relative] = entry.isDirectory() ? '<folder>' : createHash('sha256').update(await fs.readFile(absolute)).digest('hex');
  }
  return tree;
}

async function rowsOf(storageRoot: string): Promise<{ schema: ProjectSchemaStamp; tables: ProjectTableRows[] }> {
  const { session } = await currentCoreHost().projects.openProject({ storageRoot, projectName: 'the-harbor', lifetime: 'operation' });
  try {
    const tables = listProjectDataTables(session).flatMap((table) => [...readProjectRowBatches(session, table, { maxRows: 10_000, maxCharacters: 100_000_000 })]);
    return { schema: readProjectSchemaStamp(session), tables };
  } finally {
    session.close();
  }
}

beforeEach(async () => {
  work = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-transfer-')));
  homeDir = path.join(work, 'home');
  library = path.join(work, 'library');
  await writeConfig(homeDir, library);
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'the-harbor', title: 'The Harbor', logline: 'A city of glass.' });
  await writeProjectFile('cast/ada.md', '# Ada\n');
  await writeProjectFile('cast/ada-copy.md', '# Ada\n');
  await writeProjectFile('locations/pier/notes.md', 'Fog at dawn.\n');
  await fs.mkdir(path.join(library, 'the-harbor', 'empty-folder'), { recursive: true });
  await writeProjectFile('tmp/scratch.md', 'work in progress');
});

afterEach(async () => {
  await fs.rm(work, { recursive: true, force: true });
});

describe('moving a Project between this computer and Renku Cloud', () => {
  it('uploads a Project and downloads it into another library with the same rows and files, leaving .renku and tmp/ behind', async () => {
    const cloud = fakeCloud();
    await signIn(homeDir);
    const uploaded = await uploadProjectToRenkuCloud({ homeDir, projectName: 'the-harbor', fetcher: cloud.fetcher });
    expect(uploaded).toMatchObject({ projectName: 'the-harbor', origin: ORIGIN, filesSent: 2, filesSkipped: 0, files: 3 });
    expect(cloud.entries.map((entry) => entry.path).sort()).toEqual(['cast', 'cast/ada-copy.md', 'cast/ada.md', 'empty-folder', 'locations', 'locations/pier', 'locations/pier/notes.md']);
    expect(cloud.rows.some((batch) => batch.table === '__drizzle_migrations' || batch.table === 'project_store_schema')).toBe(false);
    // The bearer token goes to Renku Cloud's endpoints only, never with the file contents.
    expect(cloud.requests.filter((request) => request.url.includes('/blobs/')).every((request) => request.authorization === null)).toBe(true);
    expect(cloud.requests.filter((request) => request.url.includes('/cloud/project-transfers')).every((request) => request.authorization === 'Bearer access-1')).toBe(true);

    const otherHome = path.join(work, 'other-home');
    const otherLibrary = path.join(work, 'other-library');
    await writeConfig(otherHome, otherLibrary);
    await signIn(otherHome);
    const downloaded = await downloadProjectFromRenkuCloud({ homeDir: otherHome, projectName: 'the-harbor', fetcher: cloud.fetcher });
    expect(downloaded).toMatchObject({ projectName: 'the-harbor', projectPath: path.join(otherLibrary, 'the-harbor'), files: 3 });
    const original = await treeOf(path.join(library, 'the-harbor'));
    delete original.tmp;
    delete original['tmp/scratch.md'];
    expect(await treeOf(path.join(otherLibrary, 'the-harbor'))).toEqual(original);
    expect(await rowsOf(otherLibrary)).toEqual(await rowsOf(library));
    expect((await fs.readdir(otherLibrary)).sort()).toEqual(['the-harbor']);
  });

  it('refuses to download over a Project of the same name, before asking Renku Cloud for anything', async () => {
    const cloud = fakeCloud();
    await signIn(homeDir);
    await expect(downloadProjectFromRenkuCloud({ homeDir, projectName: 'the-harbor', fetcher: cloud.fetcher })).rejects.toMatchObject({ code: 'CORE_CLOUD_DOWNLOAD_PROJECT_EXISTS' });
    expect(cloud.requests).toEqual([]);
  });

  it('keeps nothing of a download whose Project is at another schema, and says which side to update', async () => {
    const cloud = fakeCloud();
    await signIn(homeDir);
    await uploadProjectToRenkuCloud({ homeDir, projectName: 'the-harbor', fetcher: cloud.fetcher });
    const original = cloud.fetcher;
    const newer = (async (input: string | URL | Request, init?: Parameters<typeof fetch>[1]) => {
      const response = await original(input, init);
      if (!String(input).endsWith('/cloud/project-transfers/the-harbor')) {
        return response;
      }
      const manifest = await response.json() as { schema: ProjectSchemaStamp };
      return Response.json({ ...manifest, schema: { generation: manifest.schema.generation + 1, migrations: [...manifest.schema.migrations, { hash: 'f'.repeat(64), createdAt: 1 }] } });
    }) as typeof fetch;
    const otherHome = path.join(work, 'other-home');
    const otherLibrary = path.join(work, 'other-library');
    await writeConfig(otherHome, otherLibrary);
    await signIn(otherHome);
    await fs.mkdir(otherLibrary, { recursive: true });
    await expect(downloadProjectFromRenkuCloud({ homeDir: otherHome, projectName: 'the-harbor', fetcher: newer })).rejects.toMatchObject({
      code: 'CORE_CLOUD_TRANSFER_SCHEMA_MISMATCH',
      suggestion: expect.stringContaining('Update Renku on this computer'),
    });
    expect(await fs.readdir(otherLibrary)).toEqual([]);
  });

  it('asks to sign in first', async () => {
    await expect(uploadProjectToRenkuCloud({ homeDir, projectName: 'the-harbor', fetcher: fakeCloud().fetcher })).rejects.toMatchObject({ code: 'CORE_CLOUD_SIGN_IN_REQUIRED' });
  });
});
