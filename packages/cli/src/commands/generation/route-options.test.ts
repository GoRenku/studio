import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createProjectDataService, initRenkuConfig } from '@gorenku/studio-core/server';
import { runGenerationCommand, type GenerationCommandFlags } from './command.js';

let root: string;
let homeDir: string;
let file: string;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-route-options-cli-'));
  homeDir = path.join(root, 'home');
  file = path.join(root, 'default-models.json');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'movie', title: 'Route options fixture' });
  // A fictional model family on the built-in host provider, which needs no API key.
  await fs.writeFile(file, JSON.stringify({
    formatVersion: 2,
    generationTypes: {
      image: [{ model: 'acme-still', name: 'Acme Still', providers: [{ provider: 'codex', route: 'route/acme-still', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['codex'] }],
      imageEdit: [],
      video: [],
      audio: [],
    },
  }));
});

afterAll(async () => {
  if (root) {
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function run(flags: GenerationCommandFlags) {
  const log = vi.fn();
  const code = await runGenerationCommand({ input: ['route', 'options'], flags, json: true, io: { stdout: { log }, stderr: { error: vi.fn() } }, homeDir });
  return { code, output: JSON.parse(log.mock.calls[0]![0]) };
}

it('prints the choices of one generation type with the preselected route', async () => {
  const { code, output } = await run({ project: 'movie', purpose: 'image.create', generationType: 'image', file });
  expect(code).toBe(0);
  expect(output).toEqual({
    generationType: 'image',
    generationTypeLabel: 'Image Generation',
    purpose: 'image.create',
    providers: [{ provider: 'codex', label: 'Codex (built-in)', available: true, reason: 'built-in', models: [{ key: 'acme-still', name: 'Acme Still', recommended: true }] }],
    preselected: { provider: 'codex', model: 'acme-still' },
    chooseRouteBeforeGenerating: expect.any(Boolean),
  });
});

it.each([
  ['an unknown generation type', { generationType: 'stills' }, 'CLI175'],
  ['half a suggestion', { generationType: 'image', provider: 'codex' }, 'CLI176'],
])('rejects %s', async (_name, flags, code) => {
  await expect(run({ project: 'movie', purpose: 'image.create', file, ...flags })).rejects.toMatchObject({ code });
});
