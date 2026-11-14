import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { STUDIO_EVENT_STORE_KEPT_EVENTS, resolveStudioEventStorePath } from '@gorenku/studio-core/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BusyState } from '../activity/busy-state.js';
import { Saver } from './saver.js';
import type { CloudStorageClient } from '@gorenku/studio-core/server/cloud-saves';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-saver-settings-'));
  vi.stubEnv('HOME', root);
  vi.stubEnv('XDG_CONFIG_HOME', path.join(root, '.config'));
  vi.stubEnv('XDG_STATE_HOME', path.join(root, '.local', 'state'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

it('keeps only the newest Studio events in each account archive', async () => {
  const eventStore = resolveStudioEventStorePath();
  expect(eventStore.startsWith(root)).toBe(true);
  await fs.mkdir(path.dirname(eventStore), { recursive: true });
  const createdAt = new Date(Date.now() - 86_400_000).toISOString();
  const lines = Array.from({ length: 3_000 }, (_, index) => `${JSON.stringify({
    id: `studio_event_${index}`, version: '0.1.0', createdAt, type: 'studio.browserSessionActive',
    browserSessionId: 'studio_browser_gone', source: { kind: 'studio', browserSessionId: 'studio_browser_gone' },
  })}\n`);
  await fs.writeFile(eventStore, lines.join(''));
  const archives: Buffer[] = [];
  const storage = { putSettings: async (archive: Buffer) => void archives.push(archive) } as unknown as CloudStorageClient;

  await new Saver(storage, new BusyState()).saveNow();

  const archive = JSON.parse(gunzipSync(archives[0]!).toString('utf8')) as { files: { entry: string; content: string }[] };
  const saved = Buffer.from(archive.files.find((file) => file.entry === 'studioEvents')!.content, 'base64').toString('utf8');
  expect(saved.split('\n').filter(Boolean)).toEqual(lines.slice(-STUDIO_EVENT_STORE_KEPT_EVENTS).map((line) => line.trimEnd()));
});
