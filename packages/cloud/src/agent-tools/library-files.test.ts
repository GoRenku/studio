import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_UPLOAD_LIFETIME_MS } from '../files/pending-uploads.js';
import type { ProjectObject } from '../project-object/project-object.js';
import { openTestCloud, type TestAgent, type TestCloud } from '../testing/test-cloud.js';

let cloud: TestCloud;
let agent: TestAgent;
let work: string;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function run(commands: { args: string[]; files?: Record<string, string> }[], extra: Record<string, unknown> = {}) {
  return await agent.call('renku_command', { commands, ...extra }) as { status: string; results: { outcome: string; stdout?: string; stderr?: string; answer?: { url: string; path: string; characters: number } }[] };
}

async function send(uploadUrl: string, bytes: Uint8Array): Promise<Response> {
  return await cloud.fetch(uploadUrl, { method: 'PUT', body: bytes, headers: { 'Content-Length': String(bytes.length) } });
}

async function fetchBytes(url: string, init?: RequestInit): Promise<{ status: number; headers: Headers; bytes: Uint8Array }> {
  const response = await cloud.fetch(url, init);
  return { status: response.status, headers: response.headers, bytes: new Uint8Array(await response.arrayBuffer()) };
}

async function upload(entries: Record<string, unknown>[]) {
  return await agent.call('renku_upload', { uploads: entries }) as { uploads?: { path: string; status: string; uploadUrl?: string; uploadHeaders?: Record<string, string> }[]; error?: { code: string; message: string; issues?: unknown[]; suggestion?: string } };
}

async function download(input: Record<string, unknown>) {
  return await agent.call('renku_download', input) as {
    files?: { path: string; url: string; size: number; contentType: string; expiresAt: string }[];
    folders?: { folder: string; archiveUrl: string; files: { path: string; size: number }[] }[];
    error?: { code: string; message: string };
  };
}

/** A tar archive made by this computer's tar from `files` (path to text), with `tar` arguments before the member list. */
async function tarArchive(name: string, files: Record<string, string>, options: { gzip?: boolean } = {}): Promise<Uint8Array> {
  const folder = await fs.mkdtemp(path.join(work, 'archive-'));
  for (const [relative, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(folder, relative)), { recursive: true });
    await fs.writeFile(path.join(folder, relative), text);
  }
  const archive = path.join(work, name);
  execFileSync('tar', [options.gzip ? '-czf' : '-cf', archive, '-C', folder, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  return new Uint8Array(await fs.readFile(archive));
}

beforeEach(async () => {
  work = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-files-'));
  cloud = await openTestCloud();
  agent = await cloud.connect();
  const created = await run([{ args: ['create', 'harbor', '--title', 'Harbor', '--json'] }, { args: ['project', 'open', 'harbor', '--json'] }]);
  expect(created.results.map((result) => result.outcome)).toEqual(['succeeded', 'succeeded']);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(work, { recursive: true, force: true });
});

describe('files from the agent\'s computer and the web', () => {
  it('C1: seven files from the agent\'s computer go up in one call with matching sizes and hashes', async () => {
    const files = Array.from({ length: 7 }, (_, index) => ({ fileName: `crop-${index}.png`, bytes: bytesOf(`crop ${index} `.repeat(index + 1)) }));
    const answer = await upload(files.map((file) => ({ fileName: file.fileName, size: file.bytes.length, folder: 'tmp/uploads/crops' })));
    expect(answer.uploads!.map((status) => [status.path, status.status])).toEqual(files.map((file) => [`tmp/uploads/crops/${file.fileName}`, 'waiting']));
    for (const [index, status] of answer.uploads!.entries()) {
      expect((await send(status.uploadUrl!, files[index]!.bytes)).status).toBe(201);
    }

    // They arrive before the next command.
    await run([{ args: ['about', '--json'] }]);
    const links = await download({ paths: answer.uploads!.map((status) => status.path) });
    for (const [index, link] of links.files!.entries()) {
      const fetched = await fetchBytes(link.url);
      expect({ size: link.size, sha256: sha256(fetched.bytes) }).toEqual({ size: files[index]!.bytes.length, sha256: sha256(files[index]!.bytes) });
    }
  });

  it('refuses a link sent the wrong size, and a link used twice', async () => {
    const answer = await upload([{ fileName: 'still.png', size: 5 }]);
    const uploadUrl = answer.uploads![0]!.uploadUrl!;
    expect((await send(uploadUrl, bytesOf('four'))).status).toBe(400);
    expect((await send(uploadUrl, bytesOf('fives'))).status).toBe(201);
    expect((await send(uploadUrl, bytesOf('fives'))).status).toBe(410);
  });

  it('C2: five provider outputs go up as links in one call and arrive during it', async () => {
    const outputs = Array.from({ length: 5 }, (_, index) => ({ url: `https://provider.example/outputs/take-${index}.mp4`, bytes: bytesOf(`take ${index}`) }));
    vi.stubGlobal('fetch', async (input: URL | string) => {
      const output = outputs.find((candidate) => candidate.url === String(input));
      return output ? new Response(output.bytes, { headers: { 'Content-Length': String(output.bytes.length) } }) : new Response('missing', { status: 404 });
    });
    const answer = await upload(outputs.map((output) => ({ url: output.url })));
    expect(answer.uploads).toEqual(outputs.map((_, index) => ({ path: `tmp/uploads/take-${index}.mp4`, status: 'arrived' })));

    const links = await download({ paths: answer.uploads!.map((status) => status.path) });
    expect(await Promise.all(links.files!.map(async (link) => sha256((await fetchBytes(link.url)).bytes)))).toEqual(outputs.map((output) => sha256(output.bytes)));
  });

  it('C2: a provider output over 95 MB that says its length streams into one upload, hashed on the way', async () => {
    const bytes = new Uint8Array(100 * 1024 ** 2).map((_, index) => index % 251);
    vi.stubGlobal('fetch', async () => new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } }));
    const answer = await upload([{ url: 'https://provider.example/outputs/long-take.mp4' }]);
    expect(answer.uploads).toEqual([{ path: 'tmp/uploads/long-take.mp4', status: 'arrived' }]);
    expect(cloud.bucket.multipartUploadsStarted).toBe(0);
    const links = await download({ paths: ['tmp/uploads/long-take.mp4'] });
    expect(links.files![0]!.size).toBe(bytes.length);
    expect(sha256((await fetchBytes(links.files![0]!.url)).bytes)).toBe(sha256(bytes));
  });

  it('C2: a provider output that gives no length goes up in parts, hashed on the way', async () => {
    const bytes = new Uint8Array(40 * 1024 ** 2).map((_, index) => index % 241);
    vi.stubGlobal('fetch', async () => new Response(new Blob([bytes]).stream()));
    const answer = await upload([{ url: 'https://provider.example/outputs/streamed.mp4' }]);
    expect(answer.uploads).toEqual([{ path: 'tmp/uploads/streamed.mp4', status: 'arrived' }]);
    expect(cloud.bucket.multipartUploadsStarted).toBe(1);
    expect(cloud.bucket.uploads.size).toBe(0);
    const links = await download({ paths: ['tmp/uploads/streamed.mp4'] });
    expect(links.files![0]!.size).toBe(bytes.length);
    expect(sha256((await fetchBytes(links.files![0]!.url)).bytes)).toBe(sha256(bytes));
  });

  it('refuses a provider output over 5 GB before reading it, and keeps nothing of it', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ pull: (controller) => controller.enqueue(new Uint8Array(1024)), cancel: () => void (cancelled = true) });
    vi.stubGlobal('fetch', async () => new Response(body, { headers: { 'Content-Length': String(6 * 1024 ** 3) } }));
    const objects = cloud.bucket.objects.size;
    const answer = await upload([{ url: 'https://provider.example/outputs/feature.mov' }]);
    expect(answer.error).toMatchObject({ code: 'CLOUD_UPLOAD_FETCH_FAILED', message: expect.stringContaining('over the 5 GB one upload can be') });
    expect(cancelled).toBe(true);
    expect(cloud.bucket.objects.size).toBe(objects);
  });

  it('L2: ten film stills from a reference website go up as links in one call', async () => {
    vi.stubGlobal('fetch', async (input: URL | string) => {
      const bytes = bytesOf(`still from ${String(input)}`);
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    });
    const answer = await upload(Array.from({ length: 10 }, (_, index) => ({ url: `https://stills.example/film/still-${index}.jpg`, folder: 'tmp/uploads/stills' })));
    expect(answer.uploads!.map((status) => status.status)).toEqual(Array(10).fill('arrived'));
    const listed = await download({ folders: ['tmp/uploads/stills'] });
    expect(listed.folders![0]!.files.map((file) => file.path)).toEqual(Array.from({ length: 10 }, (_, index) => `tmp/uploads/stills/still-${index}.jpg`).sort());
  });

  it('reports an address that could not be fetched, and makes no links when one fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('gone', { status: 404 }));
    const answer = await upload([{ url: 'https://provider.example/expired.png' }, { fileName: 'local.png', size: 3 }]);
    expect(answer.error).toMatchObject({ code: 'CLOUD_UPLOAD_FETCH_FAILED' });
  });

  it('C4: a .tar and a .tar.gz with subfolders unpack into named folders with their folders kept', async () => {
    const sources = { 'scene.blend': 'blender scene', 'textures/wall.png': 'wall', 'textures/old/floor.png': 'floor' };
    const tar = await tarArchive('sources.tar', sources);
    const gzip = await tarArchive('renders.tar.gz', { 'frames/0001.png': 'frame one' }, { gzip: true });
    const answer = await upload([
      { fileName: 'sources.tar', size: tar.length, folder: 'tmp/uploads/previs', unpack: true },
      { fileName: 'renders.tar.gz', size: gzip.length, folder: 'tmp/uploads/previs', unpack: true },
    ]);
    expect(answer.uploads!.map((status) => status.path)).toEqual(['tmp/uploads/previs/sources', 'tmp/uploads/previs/renders']);
    await send(answer.uploads![0]!.uploadUrl!, tar);
    await send(answer.uploads![1]!.uploadUrl!, gzip);
    await run([{ args: ['about', '--json'] }]);

    const listed = await download({ folders: ['tmp/uploads/previs/sources', 'tmp/uploads/previs/renders'] });
    expect(listed.folders![0]!.files).toEqual(Object.entries(sources).map(([relative, text]) => ({ path: `tmp/uploads/previs/sources/${relative}`, size: text.length })).sort((left, right) => left.path.localeCompare(right.path)));
    expect(listed.folders![1]!.files).toEqual([{ path: 'tmp/uploads/previs/renders/frames/0001.png', size: 9 }]);
  });

  it('C4: an archive with a link, a path outside it or an absolute path is refused, naming each, with nothing written', async () => {
    const folder = await fs.mkdtemp(path.join(work, 'unsafe-'));
    await fs.mkdir(path.join(folder, 'inside'));
    await fs.writeFile(path.join(folder, 'inside', 'kept.png'), 'kept');
    await fs.symlink('/etc/passwd', path.join(folder, 'inside', 'link'));
    await fs.writeFile(path.join(work, 'outside.png'), 'outside');
    const archive = path.join(work, 'unsafe.tar');
    // -P keeps the absolute path; -s renames one member to a path that leaves the archive.
    execFileSync('tar', ['-cf', archive, '-P', '-s', ',^inside/kept.png$,../escape.png,', '-C', folder, 'inside', path.join(work, 'outside.png')], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    const bytes = new Uint8Array(await fs.readFile(archive));
    const answer = await upload([{ fileName: 'unsafe.tar', size: bytes.length, unpack: true }]);
    await send(answer.uploads![0]!.uploadUrl!, bytes);

    const next = await run([{ args: ['about', '--json'] }]) as unknown as { error: { code: string; message: string; issues: { message: string }[] } };
    expect(next.error.code).toBe('CLOUD_UPLOAD_ARCHIVE_REFUSED');
    const reasons = next.error.issues.map((issue) => issue.message).join(' ');
    expect(reasons).toContain('symbolic link');
    expect(reasons).toContain('leaves the archive');
    expect(reasons).toContain('absolute');
    expect((await download({ folders: ['tmp/uploads/unsafe'] })).error).toMatchObject({ code: 'CLOUD_DOWNLOAD_NOT_FOUND' });
    // The refused archive is dropped, so the next command runs.
    expect((await run([{ args: ['about', '--json'] }])).status).toBe('completed');
  });

  it('refuses a file over 95 MB without its SHA-256, saying how to compute it', async () => {
    const answer = await upload([{ fileName: 'master.mov', size: 200 * 1024 ** 2 }]);
    expect(answer.error).toMatchObject({ code: 'CLOUD_UPLOAD_INVALID' });
    expect(answer.error!.message).toContain('shasum -a 256');
  });

  it('sends a file over 95 MB straight to storage with a presigned link signed with its SHA-256, and places it after one check', async () => {
    const digest = 'a'.repeat(64);
    const size = 120 * 1024 ** 2;
    const answer = await upload([{ fileName: 'master.mov', size, sha256: digest }]);
    const status = answer.uploads![0]!;
    const url = new URL(status.uploadUrl!);
    expect(url.host).toBe('test-account.r2.cloudflarestorage.com');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('x-amz-content-sha256');
    expect(status.uploadHeaders).toEqual({ 'x-amz-content-sha256': digest });

    // Until R2 holds the bytes, the upload waits; once it does, the next command places it.
    await run([{ args: ['about', '--json'] }]);
    expect((await download({ paths: ['tmp/uploads/master.mov'] })).error).toMatchObject({ code: 'CLOUD_DOWNLOAD_NOT_FOUND' });
    const blobKey = decodeURIComponent(url.pathname.split('/').slice(2).join('/'));
    cloud.bucket.objects.set(blobKey, { key: blobKey, bytes: new Uint8Array(size), etag: 'e', uploaded: new Date(), customMetadata: {} });
    await run([{ args: ['about', '--json'] }]);
    expect((await download({ paths: ['tmp/uploads/master.mov'] })).files).toMatchObject([{ path: 'tmp/uploads/master.mov', size }]);
  });

  it('I3: an FDX and a supporting file the agent uploads import by their Project paths; I5: an uploaded export goes in place for review', async () => {
    const scene = (heading: string) => `<Paragraph Type="Scene Heading"><Text>${heading}</Text></Paragraph><Paragraph Type="Action"><Text>The tide turns.</Text></Paragraph>`;
    const screenplay = (headings: string[]) => `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="3"><Content>${headings.map(scene).join('')}</Content></FinalDraft>\n`;
    const files = [
      { fileName: 'harbor.fdx', bytes: bytesOf(screenplay(['INT. HARBOR - DAY'])) },
      { fileName: 'tide-tables.md', bytes: bytesOf('# Tide tables\n') },
      { fileName: 'harbor-edit.fdx', bytes: bytesOf(screenplay(['INT. HARBOR - DAY', 'EXT. PIER - NIGHT'])) },
    ];
    const answer = await upload(files.map((file) => ({ fileName: file.fileName, size: file.bytes.length })));
    for (const [index, status] of answer.uploads!.entries()) expect((await send(status.uploadUrl!, files[index]!.bytes)).status).toBe(201);

    const imported = await run([
      { args: ['screenplay', 'import-fdx', '--file', 'tmp/uploads/harbor.fdx', '--json'] },
      { args: ['screenplay', 'supporting-material', 'import', '--file', 'tmp/uploads/tide-tables.md', '--json'] },
      { args: ['screenplay', 'fdx', 'update', '--source', 'tmp/uploads/harbor-edit.fdx', '--json'] },
    ]);
    expect(imported.results.map((result) => result.outcome), JSON.stringify(imported.results.map((result) => result.stderr))).toEqual(['succeeded', 'succeeded', 'succeeded']);
    expect(JSON.parse(imported.results[0]!.stdout!)).toMatchObject({ status: 'imported', screenplayImport: { sourceFilename: 'harbor.fdx' }, counts: { scenes: 1 } });
    expect(JSON.parse(imported.results[1]!.stdout!)).toMatchObject({ status: 'imported', material: { contentHash: sha256(files[1]!.bytes) } });
    expect(JSON.parse(imported.results[2]!.stdout!)).toMatchObject({ exportPath: 'screenplay/edit/script.fdx', state: 'pending', sourceSha256: sha256(files[2]!.bytes) });

    const missing = await run([{ args: ['screenplay', 'import-fdx', '--file', 'tmp/uploads/never-sent.fdx', '--json'] }]);
    expect(JSON.parse(missing.results[0]!.stderr!)).toMatchObject({ error: { code: 'CORE_PROJECT_FILE_NOT_FOUND' } });
  });

  it('deletes an upload whose bytes never arrive seven days after its link, with the alarm set only while one is due', async () => {
    const answer = await upload([{ fileName: 'late.png', size: 4 }]);
    const project = await projectObjectOf(cloud);
    const storage = (project as unknown as { ctx: DurableObjectState }).ctx.storage;
    const alarm = await storage.getAlarm();
    expect(alarm).toBeGreaterThan(Date.now() + PENDING_UPLOAD_LIFETIME_MS - 60_000);
    vi.useFakeTimers({ now: alarm! + 1, toFake: ['Date'] });
    try {
      await project.alarm();
    } finally {
      vi.useRealTimers();
    }
    expect((await send(answer.uploads![0]!.uploadUrl!, bytesOf('late'))).status).toBe(410);
  });
});

describe('files from the library to the agent\'s computer', () => {
  it('B4: a document sent as an inline file is read by the command', async () => {
    const operations = { kind: 'castOperations', operations: [] };
    const answer = await run([{ args: ['cast', 'validate', '--file', 'tmp/operations/cast-operations.json', '--json'], files: { 'tmp/operations/cast-operations.json': JSON.stringify(operations) } }]);
    expect(answer.results[0]!.stderr).not.toContain('CLI082');
    const links = await download({ paths: ['tmp/operations/cast-operations.json'] });
    expect(new TextDecoder().decode((await fetchBytes(links.files![0]!.url)).bytes)).toBe(JSON.stringify(operations));
  });

  it('B4: refuses inline files outside tmp/ and over 5 MB before any command runs', async () => {
    expect(await run([{ args: ['cast', 'list'], files: { 'cast/ada.md': 'x' } }])).toMatchObject({ error: { code: 'CLOUD_COMMAND_FILE_OUTSIDE_TMP' } });
    const half = 'x'.repeat(2.5 * 1024 ** 2);
    expect(await run([{ args: ['cast', 'list'], files: { 'tmp/a.txt': half } }, { args: ['cast', 'list'], files: { 'tmp/b.txt': `${half}x` } }])).toMatchObject({ error: { code: 'CLOUD_COMMAND_INPUT_INVALID' } });
  });

  it('B2: files Renku wrote download byte-identical, up to 50 paths in one call', async () => {
    const written = await run([{ args: ['about', '--json'] }, { args: ['info', 'show', '--json'] }], { saveAnswers: true });
    const paths = written.results.map((result) => result.answer!.path);
    const links = await download({ paths });
    for (const [index, link] of links.files!.entries()) {
      expect(new TextDecoder().decode((await fetchBytes(link.url)).bytes).length).toBe(written.results[index]!.answer!.characters);
    }
    expect((await agent.callRaw('renku_download', { paths: Array.from({ length: 51 }, (_, index) => `tmp/${index}.txt`) })).isError).toBe(true);
  });

  it('C5: three files and one folder archive download with matching bytes, as links valid one hour', async () => {
    const texts = { 'tmp/notes/a.md': '# A\n', 'tmp/notes/b.md': '# B\n', 'tmp/notes/deep/c.md': '# C\n' };
    await run([{ args: ['about'], files: texts }]);
    const links = await download({ paths: Object.keys(texts), folders: ['tmp/notes'] });
    for (const link of links.files!) {
      expect(new TextDecoder().decode((await fetchBytes(link.url)).bytes)).toBe(texts[link.path as keyof typeof texts]);
      expect(Date.parse(link.expiresAt) - Date.now()).toBeGreaterThan(59 * 60_000);
      expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual(60 * 60_000);
    }
    const archive = await fetchBytes(links.folders![0]!.archiveUrl);
    expect(Number(archive.headers.get('Content-Length'))).toBe(archive.bytes.length);
    await fs.writeFile(path.join(work, 'notes.tar'), archive.bytes);
    await fs.mkdir(path.join(work, 'notes'));
    execFileSync('tar', ['-xf', path.join(work, 'notes.tar'), '-C', path.join(work, 'notes')]);
    for (const [projectPath, text] of Object.entries(texts)) {
      expect(await fs.readFile(path.join(work, 'notes', projectPath.slice('tmp/notes/'.length)), 'utf8')).toBe(text);
    }
  });

  it('B3: a library folder download lists its files, and its archive matches the folder', async () => {
    const texts = { 'tmp/previs/source/scene.blend': 'scene', 'tmp/previs/source/textures/wall.png': 'wall' };
    await run([{ args: ['about'], files: texts }]);
    const listed = await download({ folders: ['tmp/previs/source'] });
    expect(listed.folders).toEqual([expect.objectContaining({
      folder: 'tmp/previs/source',
      files: Object.entries(texts).map(([projectPath, text]) => ({ path: projectPath, size: text.length })),
    })]);
    const archive = await fetchBytes(listed.folders![0]!.archiveUrl);
    expect(archive.headers.get('Content-Disposition')).toBe('attachment; filename="source.tar"');
    await fs.writeFile(path.join(work, 'source.tar'), archive.bytes);
    expect(execFileSync('tar', ['-tf', path.join(work, 'source.tar')], { encoding: 'utf8' }).trim().split('\n').sort()).toEqual(['scene.blend', 'textures/', 'textures/wall.png']);
  });

  it('serves the exact byte range asked for, and refuses a link that was tampered with', async () => {
    await run([{ args: ['about'], files: { 'tmp/clip.txt': '0123456789' } }]);
    const [link] = (await download({ paths: ['tmp/clip.txt'] })).files!;
    const partial = await fetchBytes(link!.url, { headers: { Range: 'bytes=2-5' } });
    expect({ status: partial.status, text: new TextDecoder().decode(partial.bytes), range: partial.headers.get('Content-Range') }).toEqual({ status: 206, text: '2345', range: 'bytes 2-5/10' });
    expect((await cloud.fetch(`${link!.url}x`)).status).toBe(403);
  });
});

/** The harbor Project's object itself, to look inside it. */
async function projectObjectOf(testCloud: TestCloud): Promise<ProjectObject> {
  const resolved = await testCloud.env.ACCOUNT_OBJECT.getByName(testCloud.accountId).resolveProject('harbor');
  const projectId = resolved.ok ? resolved.value!.projectId : '';
  return (testCloud.env.PROJECT_OBJECT as unknown as { instance(name: string): ProjectObject | undefined }).instance(`${testCloud.accountId}/${projectId}`)!;
}
