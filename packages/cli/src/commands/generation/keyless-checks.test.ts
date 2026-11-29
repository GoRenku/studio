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

// The fictional acme provider needs no key; nothing in this Renku home holds one.
const REVIEW = 'tmp/operations/media-generation/harbor.json';
const RECORDED_PRICE = {
  currency: 'USD',
  components: [{ unit: 'image', unitPriceUsd: 0.05, quantity: { kind: 'field', pointer: '/num_images', default: 1 } }],
  source: { kind: 'recorded', url: 'https://acme.invalid/pricing', observedAt: '2026-11-12T00:00:00.000Z' },
  notes: [],
};

let root: string;
let homeDir: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-keyless-checks-'));
  homeDir = path.join(root, 'home');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'movie', title: 'Keyless checks' });
  await writeProjectFile(REVIEW, { provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A harbor at dawn', request: { prompt: 'A harbor at dawn', num_images: 2 } });
  vi.mocked(notifyStudioGenerationPreviews).mockResolvedValue({ status: 'delivered' });
});

afterEach(async () => {
  vi.resetAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe('generation checks without provider keys', () => {
  it('F3: validates a request with no key saved', async () => {
    await expect(renku(['generation', 'validate', '--project', 'movie', '--file', REVIEW])).resolves.toMatchObject({
      exitCode: 0,
      answer: { valid: true, provider: 'acme', model: 'image-basic' },
    });
  });

  it('F4: records a price with no key, then the estimate uses it', async () => {
    const priceFile = await writeFile('price.json', RECORDED_PRICE);

    await expect(renku(['generation', 'price', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', priceFile]))
      .resolves.toMatchObject({ exitCode: 0, answer: { recorded: { price: { components: [{ unitPriceUsd: 0.05 }], source: { kind: 'recorded' } } } } });

    await expect(renku(['generation', 'price', 'show', '--provider', 'acme', '--model', 'image-basic']))
      .resolves.toMatchObject({ exitCode: 0, answer: { price: { price: { source: { kind: 'recorded' } } } } });
    await expect(renku(['generation', 'estimate', '--project', 'movie', '--file', REVIEW]))
      .resolves.toMatchObject({ exitCode: 0, answer: { state: 'computed', amountUsd: 0.1 } });
  });

  it('F2: records a schema with no key; schema show and validation then use it', async () => {
    const schemaFile = await writeFile('schema.json', {
      type: 'object',
      required: ['prompt'],
      properties: { prompt: { type: 'string' }, num_images: { type: 'integer', maximum: 1 } },
    });

    await expect(renku(['generation', 'schema', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', schemaFile]))
      .resolves.toMatchObject({ exitCode: 0, answer: { provider: 'acme', model: 'image-basic', schema: { required: ['prompt'] } } });

    await expect(renku(['generation', 'schema', 'show', '--provider', 'acme', '--model', 'image-basic']))
      .resolves.toMatchObject({ exitCode: 0, answer: { properties: { num_images: { maximum: 1 } } } });
    await expect(renku(['generation', 'validate', '--project', 'movie', '--file', REVIEW]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'ENGINE_REQUEST_INVALID' } });
  });

  it('F2: refuses a schema that is not a JSON Schema object', async () => {
    const schemaFile = await writeFile('schema.json', ['prompt']);
    await expect(renku(['generation', 'schema', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', schemaFile]))
      .resolves.toMatchObject({ exitCode: 1, error: { code: 'ENGINE_METADATA_INVALID' } });
  });

  it('F5: prepares a request with no key: validated, estimated and handed to Studio Preview', async () => {
    await expect(renku(['generation', 'prepare', '--project', 'movie', '--file', REVIEW])).resolves.toMatchObject({
      exitCode: 0,
      answer: { valid: true, estimate: { state: 'computed', amountUsd: 0.04 }, studio: { delivery: 'delivered' } },
    });
    expect(notifyStudioGenerationPreviews).toHaveBeenCalledOnce();
  });
});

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

async function writeFile(name: string, document: unknown): Promise<string> {
  const file = path.join(root, name);
  await fs.writeFile(file, JSON.stringify(document));
  return file;
}

async function writeProjectFile(relativePath: string, document: unknown): Promise<void> {
  const file = path.join(root, 'movies', 'movie', relativePath);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(document));
}
