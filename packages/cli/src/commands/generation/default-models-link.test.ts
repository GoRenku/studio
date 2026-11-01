import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runGenerationCommand } from './command.js';

let homeDir: string;

beforeEach(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-default-models-cli-'));
});

afterEach(async () => {
  await fs.rm(homeDir, { recursive: true, force: true });
});

const fictionalList = {
  formatVersion: 1,
  lanes: {
    image: [],
    imageEdit: [{ model: 'fictional-edit', name: 'Fictional Edit', providers: [{ provider: 'provider-one', route: 'provider-one/fictional-edit', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['provider-one'] }],
    video: [],
    audio: [],
  },
};

it('links the Skill Default Model List without a Project and reports an unchanged link', async () => {
  const file = path.join(homeDir, 'default-models.json');
  await fs.writeFile(file, JSON.stringify(fictionalList));
  const run = async () => {
    const log = vi.fn();
    await runGenerationCommand({
      input: ['default-models', 'link'],
      flags: { file },
      json: true,
      io: { stdout: { log }, stderr: { error: vi.fn() } },
      homeDir,
    });
    return JSON.parse(log.mock.calls[0]![0]) as { file: string; changed: boolean };
  };

  expect(await run()).toEqual({ file, changed: true });
  expect(await run()).toEqual({ file, changed: false });
});
