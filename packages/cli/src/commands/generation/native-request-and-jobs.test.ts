import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProjectDataService, initRenkuConfig } from '@gorenku/studio-core/server';
import { createMediaEngine } from '@gorenku/studio-engines';
import { createAcmeMediaProvider } from '@gorenku/studio-engines/testing';
import { runRenkuCli } from '../../cli.js';

// The fictional acme provider needs no key; nothing in this Renku home holds one.
const STILL = 'tmp/operations/media-generation/still.json';
const CLIP = 'tmp/operations/media-generation/clip.json';
const VOICE = 'tmp/operations/media-generation/voice.json';
const RECEIPT = 'tmp/operations/media-generation/still-receipt.json';

let root: string;
let homeDir: string;
let projectFolder: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-native-request-'));
  homeDir = path.join(root, 'home');
  projectFolder = path.join(root, 'movies', 'movie');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'movie', title: 'Native requests' });
  await writeProjectFile(STILL, { provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A harbor at dawn', request: { num_images: 2 } });
  await writeProjectFile(CLIP, { provider: 'acme', model: 'video-basic', mediaKind: 'video', prompt: 'Waves', request: { prompt: 'Waves', duration: 4 } });
  await writeProjectFile(RECEIPT, { requestId: 'acme-job-1' });
  await writeProjectBytes('tmp/media/still-1.png', 'first still');
  await writeProjectBytes('tmp/media/still-2.png', 'second still');
});

afterEach(async () => {
  delete process.env.RENKU_EDITION;
  delete process.env.RENKU_PROVIDER_INPUT_LINKS_URL;
  await fs.rm(root, { recursive: true, force: true });
});

describe('generation native-request', () => {
  it('F6: gives the exact provider request for each approved review, in order, with the prompt written once', async () => {
    const answer = await renkuAnswer(['generation', 'native-request', '--project', 'movie',
      '--file', STILL, '--expected-request-sha256', await sha(STILL),
      '--file', CLIP, '--expected-request-sha256', await sha(CLIP)]);

    expect(answer).toEqual({ results: [
      { review: STILL, provider: 'acme', model: 'image-basic', request: { model: 'image-basic', input: { num_images: 2, prompt: 'A harbor at dawn' } } },
      { review: CLIP, provider: 'acme', model: 'video-basic', request: { model: 'video-basic', input: { prompt: 'Waves', duration: 4 } } },
    ] });
  });

  it('pairs each review with its hash and refuses a changed review or a missing hash', async () => {
    await expect(renku(['generation', 'native-request', '--project', 'movie', '--file', STILL, '--file', CLIP, '--expected-request-sha256', await sha(STILL)]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'CLI_NATIVE_REQUEST_REVIEWS_UNPAIRED' } });
    await expect(renku(['generation', 'native-request', '--project', 'movie', '--file', CLIP, '--expected-request-sha256', await sha(STILL)]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'CLI_GENERATION_REQUEST_CHANGED' } });
  });

  it('keeps a request prompt field that deliberately differs from the review prompt', async () => {
    await writeProjectFile(CLIP, { provider: 'acme', model: 'video-basic', mediaKind: 'video', prompt: 'Waves', request: { prompt: 'Tides' } });
    await expect(renku(['generation', 'native-request', '--project', 'movie', '--file', CLIP, '--expected-request-sha256', await sha(CLIP)]))
      .resolves.toMatchObject({ exitCode: 0, answer: { results: [{ request: { input: { prompt: 'Tides' } } }] } });
  });

  it('cannot send local files from a person\'s own computer, where no link service exists', async () => {
    await writeProjectFile(STILL, stillWithReference());
    await expect(renku(['generation', 'native-request', '--project', 'movie', '--file', STILL, '--expected-request-sha256', await sha(STILL)]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE' } });
  });

  it('C6: in Renku Cloud, replaces each local file with a link from the sandbox, and writes the answer to --output', async () => {
    await writeProjectFile(STILL, stillWithReference());
    const linkRequests: unknown[] = [];
    const server = await startLinkService(linkRequests);
    process.env.RENKU_EDITION = 'cloud';
    process.env.RENKU_PROVIDER_INPUT_LINKS_URL = `${server.origin}/provider-input-links`;
    try {
      const output = path.join(root, 'native-requests.json');
      const answer = await renkuAnswer(['generation', 'native-request', '--project', 'movie', '--file', STILL, '--expected-request-sha256', await sha(STILL), '--output', output]);

      expect(answer).toEqual({ outputPath: output, results: [{ review: STILL, provider: 'acme', model: 'image-basic' }] });
      expect(JSON.parse(await fs.readFile(output, 'utf8'))).toMatchObject({ results: [{
        request: { input: { prompt: 'A harbor at dawn', reference_image_urls: ['https://links.example/tmp/media/still-1.png'] } },
      }] });
      expect(linkRequests).toEqual([{ projectFolder: expect.stringMatching(/movies\/movie$/), paths: ['tmp/media/still-1.png'] }]);
    } finally {
      await server.close();
    }
  });
});

describe('generation jobs and imports with receipts', () => {
  it('F8: records a job, lists it as unfinished, imports from it with the receipt, and closes another', async () => {
    const { jobs } = await renkuAnswer(['generation', 'job', 'record', '--project', 'movie', '--file', await writeFile('jobs.json', {
      jobs: [
        { review: STILL, expectedRequestSha256: await sha(STILL), providerJobId: 'acme-job-1' },
        { review: CLIP, expectedRequestSha256: await sha(CLIP), providerJobId: 'acme-job-2' },
      ],
    })]) as { jobs: { id: string }[] };
    expect((await renkuAnswer(['generation', 'job', 'list', '--project', 'movie', '--unfinished']) as { jobs: unknown[] }).jobs).toHaveLength(2);

    const imported = await renkuAnswer(['media', 'import', '--project', 'movie', '--purpose', 'project.cover', '--target', 'project',
      '--source', 'tmp/media/still-1.png', '--title', 'Harbor cover', '--job', jobs[0]!.id, '--receipt', path.join(projectFolder, RECEIPT)]);
    await renkuAnswer(['generation', 'job', 'close', '--project', 'movie', '--job', jobs[1]!.id, '--reason', 'failed']);

    expect(imported).toMatchObject({ generationProvenance: { provider: 'acme', model: 'image-basic', prompt: 'A harbor at dawn', request: { num_images: 2 }, receipt: { requestId: 'acme-job-1' } } });
    expect(await renkuAnswer(['generation', 'job', 'list', '--project', 'movie', '--unfinished'])).toEqual({ jobs: [] });
    expect(await renkuAnswer(['generation', 'job', 'list', '--project', 'movie'])).toMatchObject({ jobs: [{ status: 'imported' }, { status: 'closed', closeReason: 'failed' }] });
  });

  it('refuses --job with --provenance, and --job without --receipt', async () => {
    const job = await recordStillJob();
    const provenance = await writeFile('provenance.json', { provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: null, request: {} });
    const base = ['media', 'import', '--project', 'movie', '--purpose', 'project.cover', '--target', 'project', '--source', 'tmp/media/still-1.png', '--title', 'Cover', '--job', job];

    await expect(renku([...base, '--receipt', path.join(projectFolder, RECEIPT), '--provenance', provenance]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'CORE_GENERATION_IMPORT_SOURCE_CONFLICT' } });
    await expect(renku(base)).resolves.toMatchObject({ exitCode: 1, error: { code: 'CLI001' } });
  });

  it('M2: imports a list of outputs from one job in one call', async () => {
    const job = await recordStillJob();
    const list = await writeFile('imports.json', { imports: [
      { purpose: 'project.cover', target: 'project', source: 'tmp/media/still-1.png', title: 'Cover one', job, receipt: RECEIPT },
      { purpose: 'project.cover', target: 'project', source: 'tmp/media/still-2.png', title: 'Cover two', job, receipt: RECEIPT },
    ] });

    const answer = await renkuAnswer(['media', 'import', '--project', 'movie', '--file', list]) as { imports: { assetFile: { title: string }; generationJobId: string }[] };

    expect(answer.imports.map((item) => [item.assetFile.title, item.generationJobId])).toEqual([['Cover one', job], ['Cover two', job]]);
  });

  it('F15: attaches a voice sample with its recorded job and receipt', async () => {
    await writeProjectFile(VOICE, { provider: 'acme', model: 'voice-basic', mediaKind: 'audio', prompt: 'Calm', request: { text: 'Hello.', voice_id: 'narrator' } });
    await writeProjectBytes('tmp/media/narrator.wav', 'RIFF voice');
    const castFile = await writeFile('cast.json', { kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada Quill' } }] });
    await renkuAnswer(['cast', 'apply', '--project', 'movie', '--file', castFile]);
    const [ada] = await renkuAnswer(['cast', 'list', '--project', 'movie']) as { id: string }[];
    const { jobs } = await renkuAnswer(['generation', 'job', 'record', '--project', 'movie', '--file', await writeFile('voice-jobs.json', {
      jobs: [{ review: VOICE, expectedRequestSha256: await sha(VOICE), providerJobId: 'acme-voice-1' }],
    })]) as { jobs: { id: string }[] };
    const attachment = await writeFile('voice.json', {
      kind: 'castVoiceFileAttachment', castMemberId: ada!.id, name: 'calm', purpose: 'narration',
      sample: { sourceProjectRelativePath: 'tmp/media/narrator.wav', title: 'Calm narration' },
    });

    const answer = await renkuAnswer(['cast', 'voice', 'attach', '--project', 'movie', '--file', attachment, '--job', jobs[0]!.id, '--receipt', await writeFile('voice-receipt.json', { requestId: 'acme-voice-1' })]);

    expect(answer).toMatchObject({ voice: { name: 'calm', sample: { origin: 'generated', generationProvenance: { model: 'voice-basic', receipt: { requestId: 'acme-voice-1' } } } } });
    expect(await renkuAnswer(['generation', 'job', 'list', '--project', 'movie'])).toMatchObject({ jobs: [{ status: 'imported' }] });
  });
});

async function recordStillJob(): Promise<string> {
  const { jobs } = await renkuAnswer(['generation', 'job', 'record', '--project', 'movie', '--file', await writeFile('jobs.json', {
    jobs: [{ review: STILL, expectedRequestSha256: await sha(STILL), providerJobId: 'acme-job-1' }],
  })]) as { jobs: { id: string }[] };
  return jobs[0]!.id;
}

function stillWithReference() {
  return {
    provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A harbor at dawn',
    request: { reference_image_urls: [{ $file: 'tmp/media/still-1.png', mimeType: 'image/png', reviewLabel: 'Harbor still' }] },
  };
}

async function renkuAnswer(args: string[]): Promise<unknown> {
  const result = await renku(args);
  if (result.exitCode !== 0) {
    throw new Error(`renku ${args.join(' ')} failed: ${JSON.stringify(result.error)}`);
  }
  return result.answer;
}

async function renku(args: string[]): Promise<{ exitCode: number; answer?: unknown; error?: unknown }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runRenkuCli([...args, '--json'], {
    homeDir,
    mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
    io: { stdout: { log: (line: string) => stdout.push(line) }, stderr: { error: (line: string) => stderr.push(line) } },
  });
  return exitCode === 0
    ? { exitCode, answer: JSON.parse(stdout.join('\n')) }
    : { exitCode, error: (JSON.parse(stderr.join('\n')) as { error: unknown }).error };
}

async function sha(relativePath: string): Promise<string> {
  return createHash('sha256').update(await fs.readFile(path.join(projectFolder, relativePath))).digest('hex');
}

async function writeFile(name: string, document: unknown): Promise<string> {
  const file = path.join(root, name);
  await fs.writeFile(file, JSON.stringify(document));
  return file;
}

async function writeProjectFile(relativePath: string, document: unknown): Promise<void> {
  await writeProjectBytes(relativePath, JSON.stringify(document));
}

async function writeProjectBytes(relativePath: string, text: string): Promise<void> {
  const file = path.join(projectFolder, relativePath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

/** Stands in for the sandbox's provider-input link route. */
async function startLinkService(requests: unknown[]): Promise<{ origin: string; close(): Promise<void> }> {
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { projectFolder: string; paths: string[] };
      requests.push(body);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ links: body.paths.map((linkPath) => ({ path: linkPath, url: `https://links.example/${linkPath}`, expiresAt: '2026-11-13T00:00:00.000Z', contentType: 'image/png' })) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
