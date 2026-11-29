import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMediaEngine } from '@gorenku/studio-engines';
import { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { runGenerationCommand } from '../command.js';
import { runRenkuCli } from '../../../cli.js';

let homeDir: string;
beforeEach(async () => { homeDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'model-cli-'))); });
afterEach(async () => { await fs.rm(homeDir, { recursive: true, force: true }); });

it('imports, lists, shows and removes personal routes without Project setup or credentials', async () => {
  const log = vi.fn();
  const io = { stdout: { log }, stderr: { error: vi.fn() } };
  const mediaEngine = createMediaEngine([createAcmeMediaProvider()]);
  const providerCatalog = FICTIONAL_PROVIDER_DESCRIPTORS;
  const run = async (input: string[], flags = {}) => {
    await runGenerationCommand({ input: ['models', ...input], flags, json: true, io, homeDir, mediaEngine, providerCatalog });
    return JSON.parse(log.mock.calls.at(-1)![0]);
  };
  const file = path.join(homeDir, 'route.json');
  await fs.writeFile(file, JSON.stringify({ provider: 'acme', apiId: 'fixture/unindexed', name: 'New model' }));
  const imported = await run(['import'], { file, ifRevision: 'absent' });
  expect(imported.provider).toBe('acme');
  expect(imported.revision).toMatch(/^[a-f0-9]{64}$/);
  const listed = await run(['list']);
  expect(listed.routes).toHaveLength(1);
  expect((await run(['list'], { query: 'NEW model' })).routes).toHaveLength(1);
  expect((await run(['list'], { query: 'absent' })).routes).toEqual([]);
  expect(await runRenkuCli(['generation', 'models', 'list', '--query', 'absent', '--json'], { homeDir, io, mediaEngine, providerCatalog })).toBe(0);
  expect(JSON.parse(log.mock.calls.at(-1)![0]).routes).toEqual([]);
  const identity = { provider: 'acme', model: 'fixture/unindexed' };
  expect((await run(['show'], identity)).route.name).toBe('New model');
  await expect(run(['remove'], identity)).rejects.toMatchObject({ code: 'CLI001' });
  await run(['remove'], { ...identity, ifRevision: imported.revision });
  expect((await run(['list'])).routes).toEqual([]);
});

it('B5: writes a personal model guide from a Markdown file and shows it exactly as written', async () => {
  const log = vi.fn();
  const io = { stdout: { log }, stderr: { error: vi.fn() } };
  const markdown = '# Acme Still\n\nLead with the subject, then the light.\n';
  const file = path.join(homeDir, 'guide.md');
  await fs.writeFile(file, markdown);
  const identity = ['--provider', 'acme', '--model', 'acme/still-v2'];

  expect(await runRenkuCli(['generation', 'models', 'guide', 'show', ...identity, '--json'], { homeDir, io })).toBe(0);
  expect(JSON.parse(log.mock.calls.at(-1)![0])).toMatchObject({ provider: 'acme', apiId: 'acme/still-v2', markdown: null });
  expect(await runRenkuCli(['generation', 'models', 'guide', 'write', ...identity, '--file', file, '--json'], { homeDir, io })).toBe(0);
  const written = JSON.parse(log.mock.calls.at(-1)![0]);
  expect(await runRenkuCli(['generation', 'models', 'guide', 'show', ...identity, '--json'], { homeDir, io })).toBe(0);

  expect(JSON.parse(log.mock.calls.at(-1)![0])).toEqual({ provider: 'acme', apiId: 'acme/still-v2', guidePath: written.guidePath, markdown });
  expect(written.bytes).toBe(Buffer.byteLength(markdown));
});

it('refuses a guide write without a readable --file', async () => {
  const io = { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } };
  await expect(runGenerationCommand({ input: ['models', 'guide', 'write'], flags: { provider: 'acme', model: 'acme/still-v2' }, json: true, io, homeDir }))
    .rejects.toMatchObject({ code: 'CLI001' });
  await expect(runGenerationCommand({ input: ['models', 'guide', 'write'], flags: { provider: 'acme', model: 'acme/still-v2', file: path.join(homeDir, 'absent.md') }, json: true, io, homeDir }))
    .rejects.toMatchObject({ code: 'CLI_MEDIA_MODEL_FILE_INVALID' });
});
