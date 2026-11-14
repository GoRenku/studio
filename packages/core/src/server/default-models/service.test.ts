import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL_LIST_MAX_BYTES } from './document.js';
import { linkDefaultModelList, linkDefaultModelListIfUnlinked, readDefaultModelList, readImageDetailFields } from './service.js';

let homeDir: string;
let sourceDir: string;

beforeEach(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-default-models-'));
  sourceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-default-models-source-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(homeDir, { recursive: true, force: true });
  await fs.rm(sourceDir, { recursive: true, force: true });
});

function fictionalList(): { formatVersion: number; generationTypes: Record<string, Array<{ model: string; name: string; providers: Array<{ provider: string; route: string; detail?: unknown }>; recommendedFor: string[] }>> } {
  return {
    formatVersion: 2,
    generationTypes: {
      image: [],
      imageEdit: [
        { model: 'fictional-edit-2', name: 'Fictional Edit 2', providers: [{ provider: 'provider-one', route: 'fictional/provider-one', detail: { lowest: { size: 'small' }, mid: { size: 'medium' }, highest: { size: 'large' } } }, { provider: 'provider-two', route: 'fictional/provider-two', detail: { lowest: { size: 'small' }, mid: { size: 'medium' }, highest: { size: 'large' } } }], recommendedFor: ['provider-one'] },
        { model: 'fictional-edit-1.5', name: 'Fictional Edit 1.5', providers: [{ provider: 'provider-two', route: 'fictional/provider-two', detail: { lowest: { size: 'small' }, mid: { size: 'medium' }, highest: { size: 'large' } } }], recommendedFor: ['provider-two'] },
      ],
      video: [{ model: 'fictional-video', name: 'Fictional Video', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: [] }],
      audio: [],
    },
  };
}

async function writeSource(value: unknown): Promise<string> {
  const file = path.join(sourceDir, 'default-models.json');
  await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
  return file;
}

describe('Default Model List', () => {
  it('reports notLinked before the first link', async () => {
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'notLinked' });
  });

  it('records only where the list is and reads it in place', async () => {
    const file = await writeSource(fictionalList());
    await expect(linkDefaultModelList({ homeDir, file })).resolves.toEqual({ file, changed: true, generationTypes: fictionalList().generationTypes });
    await expect(linkDefaultModelList({ homeDir, file })).resolves.toMatchObject({ changed: false });

    const stateDir = path.join(homeDir, '.local', 'state', 'renku');
    expect(await fs.readdir(stateDir)).toEqual(['default-model-list-source.json']);
    expect(JSON.parse(await fs.readFile(path.join(stateDir, 'default-model-list-source.json'), 'utf8'))).toEqual({ formatVersion: 1, file });
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'linked', file, generationTypes: fictionalList().generationTypes });
  });

  it('shows an edit to the linked file without linking again', async () => {
    const list = fictionalList();
    const file = await writeSource(list);
    await linkDefaultModelList({ homeDir, file });
    list.generationTypes.audio = [{ model: 'fictional-voice', name: 'Fictional Voice', providers: [{ provider: 'provider-three', route: 'fictional/provider-three' }], recommendedFor: ['provider-three'] }];
    await writeSource(list);
    const resource = await readDefaultModelList({ homeDir });
    expect(resource.state === 'linked' && resource.generationTypes.audio).toEqual(list.generationTypes.audio);
  });

  it.each(['{', JSON.stringify({ formatVersion: 1, file: 'relative.json' })])('replaces a malformed pointer when explicitly linking a valid list (%s)', async (contents) => {
    const stateDir = path.join(homeDir, '.local', 'state', 'renku');
    const pointer = path.join(stateDir, 'default-model-list-source.json');
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(pointer, contents);
    await expect(readDefaultModelList({ homeDir })).rejects.toMatchObject({ code: 'DEFAULT_MODELS002' });

    const file = await writeSource(fictionalList());
    await expect(linkDefaultModelList({ homeDir, file })).resolves.toEqual({ file, changed: true, generationTypes: fictionalList().generationTypes });
    expect(JSON.parse(await fs.readFile(pointer, 'utf8'))).toEqual({ formatVersion: 1, file });
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'linked', file, generationTypes: fictionalList().generationTypes });
  });

  it.each(['{', JSON.stringify({ formatVersion: 1, file: '/existing/default-models.json' })])('preserves the pointer when the replacement list is invalid (%s)', async (contents) => {
    const stateDir = path.join(homeDir, '.local', 'state', 'renku');
    const pointer = path.join(stateDir, 'default-model-list-source.json');
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(pointer, contents);

    const file = await writeSource('{');
    await expect(linkDefaultModelList({ homeDir, file })).rejects.toMatchObject({ code: 'DEFAULT_MODELS001' });
    expect(await fs.readFile(pointer, 'utf8')).toBe(contents);
  });

  it('reports filesystem failures instead of treating them as malformed pointers', async () => {
    const pointer = path.join(homeDir, '.local', 'state', 'renku', 'default-model-list-source.json');
    await fs.mkdir(pointer, { recursive: true });
    const file = await writeSource(fictionalList());

    await expect(linkDefaultModelList({ homeDir, file })).rejects.toMatchObject({ code: 'DEFAULT_MODELS002' });
    expect((await fs.stat(pointer)).isDirectory()).toBe(true);
  });

  it('records a relative path as absolute', async () => {
    const file = await writeSource(fictionalList());
    const report = await linkDefaultModelList({ homeDir, file: path.relative(process.cwd(), file) });
    expect(report.file).toBe(file);
  });

  it('reports a linked file that has gone missing', async () => {
    const file = await writeSource(fictionalList());
    await linkDefaultModelList({ homeDir, file });
    await fs.rm(file);
    await expect(readDefaultModelList({ homeDir })).rejects.toMatchObject({ code: 'DEFAULT_MODELS003' });
  });

  it.each([
    ['unknown generation type', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, videoEdit: [] } }],
    ['missing generation type', { formatVersion: 2, generationTypes: { image: [], imageEdit: [], video: [] } }],
    ['wrong format version', { ...fictionalList(), formatVersion: 1 }],
    ['duplicate model key', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: [] },
      { model: 'fictional-video', name: 'B', providers: [{ provider: 'provider-two', route: 'fictional/provider-two' }], recommendedFor: [] },
    ] } }],
    ['two recommendations for one provider', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: ['provider-one'] },
      { model: 'fictional-video-2', name: 'B', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: ['provider-one'] },
    ] } }],
    ['recommendation outside providers', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: ['provider-two'] },
    ] } }],
    ['provider without a route', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one' }], recommendedFor: [] },
    ] } }],
    ['provider listed twice', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one', route: 'a' }, { provider: 'provider-one', route: 'b' }], recommendedFor: [] },
    ] } }],
    ['an image edit provider without detail levels', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, imageEdit: [
      { model: 'fictional-edit-2', name: 'A', providers: [{ provider: 'provider-one', route: 'a' }], recommendedFor: [] },
    ] } }],
    ['a detail level that is not an object', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, imageEdit: [
      { model: 'fictional-edit-2', name: 'A', providers: [{ provider: 'provider-one', route: 'a', detail: { lowest: {}, mid: {}, highest: '4K' } }], recommendedFor: [] },
    ] } }],
    ['detail levels on a video provider', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [{ provider: 'provider-one', route: 'a', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
    ] } }],
    ['empty providers', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'fictional-video', name: 'A', providers: [], recommendedFor: [] },
    ] } }],
    ['invalid model key', { ...fictionalList(), generationTypes: { ...fictionalList().generationTypes, video: [
      { model: 'Fictional Video', name: 'A', providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: [] },
    ] } }],
    ['malformed JSON', '{'],
  ])('rejects %s without linking it', async (_name, value) => {
    const file = await writeSource(value);
    await expect(linkDefaultModelList({ homeDir, file })).rejects.toMatchObject({ code: 'DEFAULT_MODELS001' });
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'notLinked' });
  });

  it('reads the native fields of one detail level for an image route', async () => {
    await expect(readImageDetailFields({ homeDir, provider: 'provider-one', route: 'fictional/provider-one', level: 'mid' })).rejects.toMatchObject({ code: 'DEFAULT_MODELS004' });
    await linkDefaultModelList({ homeDir, file: await writeSource(fictionalList()) });
    await expect(readImageDetailFields({ homeDir, provider: 'provider-one', route: 'fictional/provider-one', level: 'mid' })).resolves.toEqual({ size: 'medium' });
    await expect(readImageDetailFields({ homeDir, provider: 'provider-one', route: 'fictional/unlisted', level: 'mid' })).rejects.toMatchObject({ code: 'DEFAULT_MODELS005' });
  });

  it('rejects a list larger than the size limit', async () => {
    const list = fictionalList();
    list.generationTypes.image = [{ model: 'fictional-image', name: 'x'.repeat(DEFAULT_MODEL_LIST_MAX_BYTES), providers: [{ provider: 'provider-one', route: 'fictional/provider-one' }], recommendedFor: [] }];
    await expect(linkDefaultModelList({ homeDir, file: await writeSource(list) })).rejects.toMatchObject({ code: 'DEFAULT_MODELS001' });
  });

  it('reports an unreadable source file', async () => {
    await expect(linkDefaultModelList({ homeDir, file: path.join(sourceDir, 'missing.json') }))
      .rejects.toMatchObject({ code: 'DEFAULT_MODELS003' });
  });
});

describe('Default Model List from the bundled skills', () => {
  const reference = 'skill:media-producer/references/default-models.json';

  async function writeBundledList(list: unknown): Promise<string> {
    const skillsRoot = await fs.realpath(sourceDir);
    const file = path.join(skillsRoot, 'skills', 'media-producer', 'references', 'default-models.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(list), 'utf8');
    vi.stubEnv('RENKU_SKILLS_ROOT', skillsRoot);
    return file;
  }

  it('K4: links skill:media-producer/references/default-models.json by its reference and reads the bundled file', async () => {
    const file = await writeBundledList(fictionalList());

    await expect(linkDefaultModelList({ homeDir, file: reference }))
      .resolves.toEqual({ file: reference, changed: true, generationTypes: fictionalList().generationTypes });
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'linked', file: reference, generationTypes: fictionalList().generationTypes });

    const list = fictionalList();
    list.generationTypes.audio = [{ model: 'fictional-voice', name: 'Fictional Voice', providers: [{ provider: 'provider-one', route: 'fictional/voice' }], recommendedFor: [] }];
    await fs.writeFile(file, JSON.stringify(list), 'utf8');
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'linked', file: reference, generationTypes: list.generationTypes });
  });

  it('links a list only while none is linked, and keeps the link there is', async () => {
    await writeBundledList(fictionalList());
    const installed = await writeSource(fictionalList());

    await expect(linkDefaultModelListIfUnlinked({ homeDir, file: installed })).resolves.toMatchObject({ file: installed, changed: true });
    await expect(linkDefaultModelListIfUnlinked({ homeDir, file: reference })).resolves.toBeNull();
    await fs.rm(installed);
    await expect(linkDefaultModelListIfUnlinked({ homeDir, file: reference })).resolves.toBeNull();
    await expect(readDefaultModelList({ homeDir })).rejects.toMatchObject({ code: 'DEFAULT_MODELS003' });
  });

  it('refuses a skill reference without bundled skills, and links nothing', async () => {
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    await expect(linkDefaultModelList({ homeDir, file: 'skill:media-producer/references/default-models.json' }))
      .rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_UNAVAILABLE' });
    await expect(readDefaultModelList({ homeDir })).resolves.toEqual({ state: 'notLinked' });
  });
});
