import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readPersonalModelGuide, writePersonalModelGuide } from './personal-guides.js';
import { readMediaModel } from './service.js';

let homeDir: string;
const identity = { provider: 'acme', apiId: 'acme/still-v2' };

beforeEach(async () => { homeDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'model-guides-'))); });
afterEach(async () => { await fs.rm(homeDir, { recursive: true, force: true }); });

describe('personal model guides', () => {
  it('B5: a written guide reads back exactly as written, at the route\'s personal guide path', async () => {
    const markdown = '# Acme Still\n\nKeep prompts short — one subject, then the light.\n';
    expect(await readPersonalModelGuide({ homeDir, ...identity })).toMatchObject({ ...identity, markdown: null });

    const written = await writePersonalModelGuide({ homeDir, ...identity, markdown: Buffer.from(markdown, 'utf8') });
    const shown = await readPersonalModelGuide({ homeDir, ...identity });

    expect(shown).toEqual({ ...identity, guidePath: written.guidePath, markdown });
    expect(written).toMatchObject({ ...identity, bytes: Buffer.byteLength(markdown, 'utf8') });
    expect(written.guidePath).toBe((await readMediaModel({ homeDir, ...identity })).personalGuidePath);
    expect(await fs.readFile(written.guidePath, 'utf8')).toBe(markdown);
  });

  it('replaces the whole guide on each write and keeps other routes\' guides', async () => {
    const other = { provider: 'acme', apiId: 'acme/sketch' };
    await writePersonalModelGuide({ homeDir, ...identity, markdown: Buffer.from('First notes.') });
    await writePersonalModelGuide({ homeDir, ...other, markdown: Buffer.from('Sketch notes.') });
    await writePersonalModelGuide({ homeDir, ...identity, markdown: Buffer.from('Merged notes.') });

    expect((await readPersonalModelGuide({ homeDir, ...identity })).markdown).toBe('Merged notes.');
    expect((await readPersonalModelGuide({ homeDir, ...other })).markdown).toBe('Sketch notes.');
  });

  it('refuses a guide that is not UTF-8 or is larger than 1 MiB, and writes nothing', async () => {
    await expect(writePersonalModelGuide({ homeDir, ...identity, markdown: Uint8Array.from([0x23, 0x20, 0xff, 0xfe]) }))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_MODEL_GUIDE_INVALID' });
    await expect(writePersonalModelGuide({ homeDir, ...identity, markdown: Buffer.alloc(1024 * 1024 + 1, 0x61) }))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_MODEL_GUIDE_INVALID' });
    expect((await readPersonalModelGuide({ homeDir, ...identity })).markdown).toBeNull();
  });

  it('refuses an empty provider or model', async () => {
    await expect(readPersonalModelGuide({ homeDir, provider: '', apiId: 'acme/still-v2' }))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_MODEL_LIBRARY_INVALID' });
    await expect(writePersonalModelGuide({ homeDir, provider: 'acme', apiId: ' ', markdown: Buffer.from('Notes.') }))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_MODEL_LIBRARY_INVALID' });
  });
});
