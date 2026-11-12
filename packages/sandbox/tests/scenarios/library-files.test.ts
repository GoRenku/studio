import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { providerInputLinksRoute } from '../../src/processes/control-routes/provider-input-links.js';
import { appendTarMember, fetchBytes, packFolderContents, placeFile, readFolderFiles, uploadLocalFiles, type UploadStatus } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { startFakeProviderMcp } from './harness/fake-provider-mcp.js';
import { createSmallProject, writeScenarioMedia, writeScenarioSheets, type ScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { sendBytes, startLoopbackServer } from './harness/loopback-server.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

interface FileLink {
  path: string;
  url: string;
  expiresAt: string;
  size: number;
  contentType: string;
}

interface FolderArchive {
  folder: string;
  archiveUrl: string;
  expiresAt: string;
  files: { path: string; size: number }[];
}

interface DownloadReport {
  files: FileLink[];
  folders: FolderArchive[];
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe('B, C, D and L. Files in and out of the library', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let media: ScenarioMedia;
  let harborId: string;

  beforeAll(async () => {
    project = await createSmallProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    media = await writeScenarioMedia(path.join(project.root, 'agent-computer'));
    harborId = (await runLocalRenkuJson<{ id: string }[]>(project.homeDir, ['location', 'list'], project.projectFolder))[0]!.id;
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  const uploadCalls = () => agent.calls.filter((call) => call.tool === 'renku_upload').length;

  it('C1: seven files from the agent\'s computer go up in one call with matching sizes and hashes', async () => {
    const sheets = await writeScenarioSheets(path.join(project.root, 'agent-computer', 'crops'), 2);
    const files = [media.png, media.mp4, media.mp3, media.pdf, media.fdx, ...sheets];
    const before = uploadCalls();

    const statuses = await uploadLocalFiles(agent, files.map((file) => ({ file, folder: 'tmp/c1' })));
    await agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] });

    expect(uploadCalls() - before).toBe(1);
    expect(statuses.map((status) => [status.path, status.status])).toEqual(files.map((file) => [`tmp/c1/${path.basename(file)}`, 'waiting']));
    for (const file of files) {
      const arrived = await fs.readFile(path.join(project.projectFolder, 'tmp', 'c1', path.basename(file)));
      const sent = await fs.readFile(file);
      expect([arrived.length, sha256(arrived)]).toEqual([sent.length, sha256(sent)]);
    }
  });

  it('C5: three files and one folder archive download with matching bytes', async () => {
    const paths = ['tmp/c1/still.png', 'tmp/c1/clip.mp4', 'tmp/c1/notes.pdf'];

    const report = await agent.call<DownloadReport>('renku_download', { paths, folders: ['tmp/c1'] });

    expect(report.files.map((file) => [file.path, file.contentType])).toEqual([['tmp/c1/still.png', 'image/png'], ['tmp/c1/clip.mp4', 'video/mp4'], ['tmp/c1/notes.pdf', 'application/octet-stream']]);
    for (const file of report.files) {
      const bytes = await fetchBytes(file.url);
      expect(bytes).toEqual(await fs.readFile(path.join(project.projectFolder, file.path)));
      expect(file.size).toBe(bytes.length);
    }
    const unpacked = await unpackDownloadedArchive(report.folders[0]!.archiveUrl, 'c5');
    expect(await readFolderFiles(unpacked)).toEqual(await readFolderFiles(path.join(project.projectFolder, 'tmp', 'c1')));
  });

  it('C2: five provider outputs go up as links in one call', async () => {
    const provider = await startFakeProviderMcp({ jobDurationMs: 1 });
    try {
      const outputs = await providerOutputs(provider, ['harbor', 'market', 'tower', 'chapel', 'docks']);
      const before = uploadCalls();

      const { uploads } = await agent.call<{ uploads: UploadStatus[] }>('renku_upload', {
        uploads: outputs.map((url, index) => ({ url, fileName: `take-${index + 1}.png`, folder: 'tmp/provider' })),
      });

      expect(uploadCalls() - before).toBe(1);
      expect(uploads).toEqual(outputs.map((_, index) => ({ path: `tmp/provider/take-${index + 1}.png`, status: 'arrived' })));
      for (const [index, url] of outputs.entries()) {
        expect(await fs.readFile(path.join(project.projectFolder, uploads[index]!.path))).toEqual(await fetchBytes(url));
      }
    } finally {
      await provider.close();
    }
  });

  it('L2: ten film stills from a reference website go up as links in one call', async () => {
    const stills = await writeScenarioSheets(path.join(project.root, 'reference-site'), 10);
    const site = await startLoopbackServer(async (request: IncomingMessage, response: ServerResponse, url: URL) => {
      sendBytes(request, response, await fs.readFile(path.join(project.root, 'reference-site', path.basename(url.pathname))), { 'Content-Type': 'image/png' });
    });
    try {
      const before = uploadCalls();

      const { uploads } = await agent.call<{ uploads: UploadStatus[] }>('renku_upload', {
        uploads: stills.map((still) => ({ url: `${site.origin}/stills/${path.basename(still)}`, folder: 'tmp/references/stills' })),
      });

      expect(uploadCalls() - before).toBe(1);
      expect(uploads.map((upload) => upload.status)).toEqual(Array(10).fill('arrived'));
      for (const [index, still] of stills.entries()) {
        expect(uploads[index]!.path).toBe(`tmp/references/stills/${path.basename(still)}`);
        expect(await fs.readFile(path.join(project.projectFolder, uploads[index]!.path))).toEqual(await fs.readFile(still));
      }
    } finally {
      await site.close();
    }
  });

  it('C4: a .tar and a .tar.gz with subfolders unpack into named folders with their folders kept', async () => {
    const parent = path.join(project.root, 'agent-computer', 'c4');
    await writeTree(path.join(parent, 'sources'), { 'build_previs.py': '# scene\n', 'textures/wall.png': 'png', 'shots/a/cameras.json': '{"cameras":[]}' });
    await writeTree(path.join(parent, 'props'), { 'lamp/lamp.obj': 'o lamp\n' });
    packFolderContents(path.join(parent, 'sources'), path.join(parent, 'sources.tar'));
    packFolderContents(path.join(parent, 'props'), path.join(parent, 'props.tar.gz'));

    const statuses = await uploadLocalFiles(agent, [
      { file: path.join(parent, 'sources.tar'), folder: 'tmp/previs', unpack: true },
      { file: path.join(parent, 'props.tar.gz'), folder: 'tmp/previs', unpack: true },
    ]);
    await agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] });

    expect(statuses.map((status) => status.path)).toEqual(['tmp/previs/sources', 'tmp/previs/props']);
    expect(await readFolderFiles(path.join(project.projectFolder, 'tmp', 'previs', 'sources'))).toEqual(await readFolderFiles(path.join(parent, 'sources')));
    expect(await readFolderFiles(path.join(project.projectFolder, 'tmp', 'previs', 'props'))).toEqual(await readFolderFiles(path.join(parent, 'props')));
    expect((await fs.readdir(path.join(project.projectFolder, 'tmp', 'previs'))).sort()).toEqual(['props', 'sources']);
  });

  it('C4: an archive with a link, a path outside it or an absolute path is refused, naming each, with nothing written', async () => {
    const parent = path.join(project.root, 'agent-computer', 'c4-unsafe');
    await writeTree(path.join(parent, 'sources'), { 'build_previs.py': '# scene\n' });
    await fs.symlink('/etc/hosts', path.join(parent, 'sources', 'hosts'));
    await fs.writeFile(path.join(parent, 'escape.txt'), 'outside');
    const archive = path.join(parent, 'unsafe.tar');
    packFolderContents(path.join(parent, 'sources'), archive);
    appendTarMember(archive, path.join(parent, 'sources'), '../escape.txt');
    appendTarMember(archive, parent, path.join(parent, 'escape.txt'));
    const castBefore = await runLocalRenkuJson<unknown[]>(project.homeDir, ['cast', 'list'], project.projectFolder);
    const castApply: RenkuCommandStep = {
      args: ['cast', 'apply', '--file', 'tmp/operations/cast-ivy.json', '--json'],
      files: { 'tmp/operations/cast-ivy.json': JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'ivy', handle: 'ivy', name: 'Ivy Lark' } }] }) },
    };

    await uploadLocalFiles(agent, [{ file: archive, folder: 'tmp/unsafe', unpack: true }]);
    const failure = await agent.callForError('renku_command', { commands: [castApply] });

    expect(failure.code).toBe('SANDBOX_UPLOAD_ARCHIVE_UNSAFE');
    expect((failure.issues as { message: string }[]).map((issue) => issue.message)).toEqual(expect.arrayContaining([
      './hosts is not a regular file or folder.',
      '../escape.txt has a .. segment that reaches outside the archive.',
      `${path.join(parent, 'escape.txt')} has an absolute path.`,
    ]));
    expect(await fs.stat(path.join(project.projectFolder, 'tmp', 'unsafe')).catch(() => null)).toBeNull();
    expect(await fs.stat(path.join(project.projectFolder, 'tmp', 'escape.txt')).catch(() => null)).toBeNull();
    expect(await runLocalRenkuJson<unknown[]>(project.homeDir, ['cast', 'list'], project.projectFolder)).toEqual(castBefore);
    // The refused archive is dropped, so the next call runs.
    expect(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] })).toMatchObject({ status: 'completed' });
  });

  it('B2: a supporting document and a sheet Renku wrote into the library download byte-identical', async () => {
    const twin = await createLocalTwin(project);
    await uploadLocalFiles(agent, [{ file: media.pdf }, { file: media.png }]);
    await placeFile(twin, 'tmp/uploads/notes.pdf', media.pdf);
    await placeFile(twin, 'tmp/uploads/still.png', media.png);
    const steps: RenkuCommandStep[] = [
      { args: ['screenplay', 'supporting-material', 'import', '--file', 'tmp/uploads/notes.pdf', '--json'] },
      { args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', 'tmp/uploads/still.png', '--title', 'Harbor sheet', '--json'] },
    ];

    const report = await agent.call<CommandBatchReport & { status: 'completed' }>('renku_command', { commands: steps });
    await twin.run(steps);
    const written = [
      (JSON.parse(report.results[0]!.stdout!) as { material: { projectRelativePath: string } }).material.projectRelativePath,
      (JSON.parse(report.results[1]!.stdout!) as { assetFile: { projectRelativePath: string } }).assetFile.projectRelativePath,
    ];
    const { files } = await agent.call<DownloadReport>('renku_download', { paths: written });

    expect(written).toEqual(['screenplay/notes.pdf', 'locations/harbor/still.png']);
    expect(await fetchBytes(files[0]!.url)).toEqual(await fs.readFile(media.pdf));
    expect(await fetchBytes(files[1]!.url)).toEqual(await fs.readFile(media.png));
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('B3: a library folder download lists its files, and its archive matches the folder', async () => {
    const { folders } = await agent.call<DownloadReport>('renku_download', { folders: ['locations/harbor'] });

    const listed = await readFolderFiles(path.join(project.projectFolder, 'locations', 'harbor'));
    expect(folders).toEqual([{ folder: 'locations/harbor', archiveUrl: expect.any(String), expiresAt: expect.any(String), files: [...listed].map(([name, bytes]) => ({ path: `locations/harbor/${name}`, size: bytes.length })) }]);
    const unpacked = await unpackDownloadedArchive(folders[0]!.archiveUrl, 'b3');
    expect(await readFolderFiles(unpacked)).toEqual(listed);
  });

  it('D1: renku_view returns previews up to 1,024 pixels, at most 8 per call', async () => {
    const large = path.join(project.projectFolder, 'tmp', 'd1', 'wide.png');
    await fs.mkdir(path.dirname(large), { recursive: true });
    await sharp({ create: { width: 2000, height: 1000, channels: 3, background: { r: 40, g: 90, b: 140 } } }).png().toFile(large);

    const result = await callView({ paths: ['tmp/d1/wide.png', 'tmp/c1/still.png'] });
    const tooMany = await callView({ paths: ['tmp/d1/wide.png', 'tmp/c1/clip.mp4'], videoTimes: [0, 1, 2, 3, 4, 5, 6, 7] });

    const sizes = await Promise.all(previewImages(result).map(async (data) => (await sharp(Buffer.from(data, 'base64')).metadata())));
    expect(sizes.map(({ width, height }) => [width, height])).toEqual([[1024, 512], [16, 16]]);
    expect(tooMany.isError).toBe(true);
    expect(tooMany.structuredContent).toMatchObject({ error: { code: 'SANDBOX_VIEW_UNSUPPORTED' } });
  });

  it('D2: originals download byte-identical for inspection at full size', async () => {
    const { files } = await agent.call<DownloadReport>('renku_download', { paths: ['tmp/d1/wide.png'] });

    expect(await fetchBytes(files[0]!.url)).toEqual(await fs.readFile(path.join(project.projectFolder, 'tmp', 'd1', 'wide.png')));
  });

  it('D3: renku_view returns video frames at the times asked for', async () => {
    const result = await callView({ paths: ['tmp/c1/clip.mp4'], videoTimes: [0, 6] });

    expect(result.content.filter((item) => item.type === 'text').map((item) => (item as { text: string }).text)).toEqual(['tmp/c1/clip.mp4 at 0s', 'tmp/c1/clip.mp4 at 6s']);
    expect(previewImages(result)).toHaveLength(2);
  });

  it('D4: download and provider-input links serve the exact byte range asked for', async () => {
    const clip = await fs.readFile(path.join(project.projectFolder, 'tmp', 'c1', 'clip.mp4'));
    const download = await agent.call<DownloadReport>('renku_download', { paths: ['tmp/c1/clip.mp4'] });
    const providerInput = await agent.call<DownloadReport>('renku_download', { paths: ['tmp/c1/clip.mp4'], providerInput: true });

    for (const link of [download.files[0]!, providerInput.files[0]!]) {
      const part = await fetch(link.url, { headers: { Range: 'bytes=1000-4095' } });
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes 1000-4095/${clip.length}`);
      expect(Buffer.from(await part.arrayBuffer())).toEqual(clip.subarray(1000, 4096));
    }
    expect((await fetch(providerInput.files[0]!.url)).headers.get('content-type')).toBe('video/mp4');
  });

  it('gives provider-input links to commands in the container through the control route, and to no one else', async () => {
    const route = providerInputLinksRoute({ storage: agent.storage.client, links: agent.links.client });
    const control = await startLoopbackServer(async (request, response) => route(request, response));
    try {
      const answer = await fetch(`${control.origin}/provider-input-links`, { method: 'POST', body: JSON.stringify({ projectFolder: project.projectFolder, paths: ['tmp/c1/still.png'] }) });
      const { links } = (await answer.json()) as { links: { path: string; url: string; expiresAt: string; contentType: string }[] };
      const fetched = await fetch(links[0]!.url);

      expect(links).toEqual([{ path: 'tmp/c1/still.png', url: expect.any(String), expiresAt: expect.any(String), contentType: 'image/png' }]);
      expect(Date.parse(links[0]!.expiresAt) - Date.now()).toBeGreaterThan(23 * 3_600_000);
      expect(fetched.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await fetched.arrayBuffer())).toEqual(await fs.readFile(media.png));
      const outside = await fetch(`${control.origin}/provider-input-links`, { method: 'POST', body: JSON.stringify({ projectFolder: path.join(project.root, 'agent-computer'), paths: ['still.png'] }) });
      expect(outside.status).toBe(400);
    } finally {
      await control.close();
    }
    const refused = recordingResponse();
    await route({ socket: { remoteAddress: '10.0.0.7' } } as unknown as IncomingMessage, refused.response);
    expect(refused.answer()).toEqual({ status: 403, body: { error: { code: 'SANDBOX_CONTROL_LOOPBACK_ONLY', message: expect.any(String) } } });
  });

  it('B3: a folder archive holding the project database packs SQLite\'s consistent copy, never the live file', async () => {
    const livePath = path.join(project.projectFolder, '.renku', 'project.sqlite');
    const live = new Database(livePath);
    try {
      // A committed write the live database file does not hold yet: it waits in the write-ahead log.
      live.pragma('journal_mode = WAL');
      live.pragma('wal_autocheckpoint = 0');
      live.exec('CREATE TABLE scenario_pending_write (note TEXT)');
      live.prepare('INSERT INTO scenario_pending_write VALUES (?)').run('kept');
      const liveFileAlone = path.join(project.root, 'agent-computer', 'live-file-alone', 'project.sqlite');
      await fs.mkdir(path.dirname(liveFileAlone), { recursive: true });
      await fs.copyFile(livePath, liveFileAlone);
      const alone = new Database(liveFileAlone, { readonly: true });
      try {
        expect(alone.prepare("SELECT name FROM sqlite_master WHERE name = 'scenario_pending_write'").all()).toEqual([]);
      } finally {
        alone.close();
      }

      const { folders } = await agent.call<DownloadReport>('renku_download', { folders: ['.renku'] });

      const archived = folders[0]!.files.map((file) => file.path);
      expect(archived).toContain('.renku/project.sqlite');
      expect(archived.filter((file) => /-(wal|shm|journal)$/.test(file))).toEqual([]);
      const unpacked = await unpackDownloadedArchive(folders[0]!.archiveUrl, 'b3-database');
      expect([...(await readFolderFiles(unpacked)).keys()].map((file) => `.renku/${file}`)).toEqual(archived);
      const copy = new Database(path.join(unpacked, 'project.sqlite'), { readonly: true });
      try {
        expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
        expect(copy.prepare('SELECT note FROM scenario_pending_write').all()).toEqual([{ note: 'kept' }]);
      } finally {
        copy.close();
      }
    } finally {
      live.exec('DROP TABLE scenario_pending_write');
      live.close();
    }
  });

  async function callView(input: Record<string, unknown>): Promise<CallToolResult> {
    return (await agent.client.callTool({ name: 'renku_view', arguments: input })) as CallToolResult;
  }

  /** Downloads a folder archive and unpacks it into its own folder, as `tar -xf <archive> -C <folder>` does. */
  async function unpackDownloadedArchive(url: string, name: string): Promise<string> {
    const downloads = path.join(project.root, 'agent-computer', 'downloads');
    const folder = path.join(downloads, name);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(downloads, `${name}.tar`), await fetchBytes(url));
    execFileSync('tar', ['-xf', path.join(downloads, `${name}.tar`), '-C', folder]);
    return folder;
  }
});

function previewImages(result: CallToolResult): string[] {
  return result.content.filter((item) => item.type === 'image').map((item) => (item as { data: string }).data);
}

async function writeTree(root: string, files: Record<string, string>): Promise<void> {
  for (const [relativePath, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, relativePath)), { recursive: true });
    await fs.writeFile(path.join(root, relativePath), text);
  }
}

/** Submits one acme image job per prompt, waits for each, and returns their result addresses. */
async function providerOutputs(provider: Awaited<ReturnType<typeof startFakeProviderMcp>>, prompts: string[]): Promise<string[]> {
  const jobs = [];
  for (const prompt of prompts) {
    jobs.push(await provider.call<{ jobId: string }>('submit', { model: 'image-basic', input: { prompt } }));
  }
  const urls = [];
  for (const { jobId } of jobs) {
    while ((await provider.call<{ status: string }>('status', { jobId })).status !== 'completed') {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    urls.push((await provider.call<{ files: { url: string }[] }>('result', { jobId })).files[0]!.url);
  }
  return urls;
}

/** A ServerResponse stand-in that keeps what a route wrote. */
function recordingResponse(): { response: ServerResponse; answer(): { status: number; body: unknown } } {
  let body = '';
  const response = {
    headersSent: false,
    statusCode: 200,
    setHeader: () => undefined,
    end: (text?: string) => {
      body = text ?? '';
    },
  };
  return {
    response: response as unknown as ServerResponse,
    answer: () => ({ status: response.statusCode, body: JSON.parse(body) as unknown }),
  };
}
