import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initRenkuConfig } from '../config/index.js';
import { createProjectDataService } from '../project-data-service.js';
import { describeRouteChoice } from './service.js';

const service = createProjectDataService();
// Fictional model families: route choice lists whatever the Skill's Default Model List names.
const defaultModels = {
  formatVersion: 1,
  lanes: {
    image: [],
    imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'fal-ai', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }, { provider: 'replicate', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['fal-ai'] },
      { model: 'acme-restyle', name: 'Acme Restyle', providers: [{ provider: 'fal-ai', route: 'route/acme-restyle', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
      { model: 'acme-host-edit', name: 'Acme Host Edit', providers: [{ provider: 'codex', route: 'route/acme-host-edit', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['codex'] },
    ],
    video: [],
    audio: [],
  },
};

let root: string;
let homeDir: string;
let defaultModelList: string;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-route-choice-'));
  homeDir = path.join(root, 'home');
  defaultModelList = path.join(root, 'default-models.json');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'FAL_KEY=test-key\n');
  await service.createMovieProject({ homeDir, projectName: 'movie', title: 'Route choice fixture' });
});

afterAll(async () => {
  if (root) {
    await fs.rm(root, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  await fs.writeFile(defaultModelList, JSON.stringify(defaultModels));
  await service.updateGenerationLaneSettings({ homeDir, projectName: 'movie', lane: 'imageEdit', provider: 'fal-ai', model: null, chooseRouteBeforeGenerating: true });
});

async function describeImageEdit(suggested?: { provider: string; model: string }) {
  return (await describeRouteChoice({ homeDir, projectName: 'movie', purpose: 'image.edit', lane: 'imageEdit', defaultModelList, suggested })).options;
}

describe('describeRouteChoice', () => {
  it('lists the lane providers with key status and preselects the lane recommendation', async () => {
    await expect(describeImageEdit()).resolves.toEqual({
      lane: 'imageEdit',
      laneLabel: 'Image Editing',
      purpose: 'image.edit',
      chooseRouteBeforeGenerating: true,
      preselected: { provider: 'fal-ai', model: 'acme-retouch' },
      providers: [
        { provider: 'fal-ai', label: 'Fal.ai', available: true, models: [
          { key: 'acme-retouch', name: 'Acme Retouch', recommended: true },
          { key: 'acme-restyle', name: 'Acme Restyle', recommended: false },
        ] },
        { provider: 'replicate', label: 'Replicate', available: false, models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] },
        { provider: 'codex', label: 'Codex (built-in)', available: true, models: [{ key: 'acme-host-edit', name: 'Acme Host Edit', recommended: true }] },
      ],
    });
  });

  it('preselects the saved lane model, or a suggestion on a provider with a key', async () => {
    await service.updateGenerationLaneSettings({ homeDir, projectName: 'movie', lane: 'imageEdit', model: { key: 'acme-restyle', name: 'Acme Restyle' } });
    expect((await describeImageEdit()).preselected).toEqual({ provider: 'fal-ai', model: 'acme-restyle' });
    expect((await describeImageEdit({ provider: 'codex', model: 'acme-host-edit' })).preselected).toEqual({ provider: 'codex', model: 'acme-host-edit' });
    expect((await describeImageEdit({ provider: 'replicate', model: 'acme-retouch' })).preselected).toEqual({ provider: 'fal-ai', model: 'acme-restyle' });
  });

  it('reads the current list file each time', async () => {
    await describeImageEdit();
    await fs.writeFile(defaultModelList, JSON.stringify({ ...defaultModels, lanes: { ...defaultModels.lanes, imageEdit: [defaultModels.lanes.imageEdit[2]] } }));
    expect((await describeImageEdit()).providers.map((option) => option.provider)).toEqual(['codex']);
  });

  it('rejects a purpose outside the named lane', async () => {
    await expect(describeRouteChoice({ homeDir, projectName: 'movie', purpose: 'cast.profile', lane: 'imageEdit', defaultModelList }))
      .rejects.toMatchObject({ code: 'ROUTE_CHOICE001' });
  });

  it('fails clearly when the list names a provider this runtime does not know', async () => {
    await fs.writeFile(defaultModelList, JSON.stringify({ ...defaultModels, lanes: { ...defaultModels.lanes, imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme-unknown', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
    ] } }));
    await expect(describeImageEdit()).rejects.toMatchObject({ code: 'ROUTE_CHOICE002' });
  });
});
