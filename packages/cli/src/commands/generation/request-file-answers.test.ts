import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProjectDataService, initRenkuConfig, notifyStudioGenerationPreviews } from '@gorenku/studio-core/server';
import { createMediaEngine } from '@gorenku/studio-engines';
import { createAcmeMediaProvider } from '@gorenku/studio-engines/testing';
import { runRenkuCli } from '../../cli.js';

vi.mock('@gorenku/studio-core/server', async (original) => ({
  ...await original<typeof import('@gorenku/studio-core/server')>(),
  notifyStudioGenerationPreviews: vi.fn(),
}));

const REVIEWS = 'tmp/operations/media-generation';

let root: string;
let homeDir: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-request-lists-'));
  homeDir = path.join(root, 'home');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'movie', title: 'Request lists' });
  vi.mocked(notifyStudioGenerationPreviews).mockResolvedValue({ status: 'delivered' });
});

afterEach(async () => {
  vi.resetAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe('generation validate, estimate and prepare with several request files', () => {
  it('F9: twelve candidate requests validate in one command and estimate in another, each answer in order', async () => {
    const files = await writeCandidateRequests(12);

    const validated = await renku(['generation', 'validate', '--project', 'movie', ...fileFlags(files)]);
    const estimated = await renku(['generation', 'estimate', '--project', 'movie', ...fileFlags(files)]);

    expect(validated).toMatchObject({ exitCode: 0 });
    expect((validated.answer as { results: unknown[] }).results).toEqual(files.map((file) => ({
      review: file, valid: true, provider: 'acme', model: 'image-basic', mediaKind: 'image', requestSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    })));
    expect(estimated).toMatchObject({ exitCode: 0 });
    expect((estimated.answer as { results: unknown[] }).results).toEqual(files.map((file, index) => expect.objectContaining({
      review: file, state: 'computed', amountUsd: 0.02 * (index % 2 + 1),
    })));
  });

  it('one file keeps its single answer', async () => {
    const [file] = await writeCandidateRequests(1);
    await expect(renku(['generation', 'validate', '--project', 'movie', '--file', file!])).resolves.toMatchObject({
      exitCode: 0,
      answer: { valid: true, provider: 'acme', requestSha256: expect.any(String) },
    });
    const answer = (await renku(['generation', 'validate', '--project', 'movie', '--file', file!])).answer;
    expect(answer).not.toHaveProperty('results');
    expect(answer).not.toHaveProperty('review');
  });

  it('F9: a list with bad requests fails once, naming every failing file with its own error', async () => {
    const [good] = await writeCandidateRequests(1);
    const invalid = await writeProjectFile(`${REVIEWS}/invalid.json`, review('', { num_images: 9 }));
    const missing = `${REVIEWS}/missing.json`;

    const result = await renku(['generation', 'validate', '--project', 'movie', '--file', good!, '--file', invalid, '--file', missing]);

    expect(result).toMatchObject({
      exitCode: 1,
      error: { code: 'CLI_GENERATION_REQUESTS_FAILED', message: '2 of 3 generation requests failed.' },
    });
    const failures = result.issues!.filter((issue) => issue.location.path[0] === 'files');
    expect(failures.map((issue) => [issue.location.path, issue.location.filePath])).toEqual([
      [['files', '1'], invalid],
      [['files', '2'], missing],
    ]);
    expect(failures[0]).toMatchObject({ code: 'ENGINE_REQUEST_INVALID', message: expect.stringMatching(new RegExp(`^${invalid}: `, 'u')) });
  });

  it('prepare validates every file, then hands all previews to Studio in one notification', async () => {
    const files = await writeCandidateRequests(3);

    const result = await renku(['generation', 'prepare', '--project', 'movie', ...fileFlags(files)]);

    expect(result).toMatchObject({ exitCode: 0, answer: { studio: { delivery: 'delivered' } } });
    expect((result.answer as { results: unknown[] }).results).toEqual(files.map((file) => expect.objectContaining({
      review: file, valid: true, estimate: expect.objectContaining({ state: 'computed' }), diagnostics: expect.any(Array),
    })));
    expect(notifyStudioGenerationPreviews).toHaveBeenCalledOnce();
    expect(vi.mocked(notifyStudioGenerationPreviews).mock.calls[0]![0].notification).toMatchObject({
      source: { kind: 'cli', command: 'generation prepare' },
      previews: files.map((documentPath) => expect.objectContaining({ documentPath })),
    });
  });

  it('prepare delivers no preview when any file fails', async () => {
    const [good] = await writeCandidateRequests(1);
    const invalid = await writeProjectFile(`${REVIEWS}/invalid.json`, review('', {}));

    await expect(renku(['generation', 'prepare', '--project', 'movie', '--file', good!, '--file', invalid]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'CLI_GENERATION_REQUESTS_FAILED' } });
    expect(notifyStudioGenerationPreviews).not.toHaveBeenCalled();
  });
});

interface DiagnosticIssueAnswer {
  code: string;
  message: string;
  location: { path: string[]; filePath?: string };
}

async function renku(args: string[]): Promise<{ exitCode: number; answer?: unknown; error?: unknown; issues?: DiagnosticIssueAnswer[] }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runRenkuCli([...args, '--json'], {
    homeDir,
    mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
    io: { stdout: { log: (line: string) => stdout.push(line) }, stderr: { error: (line: string) => stderr.push(line) } },
  });
  if (exitCode === 0) {
    return { exitCode, answer: JSON.parse(stdout.join('\n')) };
  }
  const failure = JSON.parse(stderr.join('\n')) as { error: unknown; issues: DiagnosticIssueAnswer[] };
  return { exitCode, error: failure.error, issues: failure.issues };
}

function fileFlags(files: string[]): string[] {
  return files.flatMap((file) => ['--file', file]);
}

function review(prompt: string, request: Record<string, unknown>) {
  return { provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt, request: { prompt, ...request } };
}

/** Candidate requests of one casting round: alternately one and two images. */
async function writeCandidateRequests(count: number): Promise<string[]> {
  return Promise.all(Array.from({ length: count }, (_, index) => writeProjectFile(
    `${REVIEWS}/candidate-${index + 1}.json`,
    review(`Candidate ${index + 1} at the harbor`, { num_images: index % 2 + 1 }),
  )));
}

async function writeProjectFile(relativePath: string, document: unknown): Promise<string> {
  const file = path.join(root, 'movies', 'movie', relativePath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(document));
  return relativePath;
}
