import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initRenkuConfig } from '../config/index.js';
import { createProjectDataService } from '../project-data-service.js';
import { createLocalProviderAvailabilityReader, type ProviderAvailabilityReader } from '../provider-availability/index.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { describeRouteChoice } from './service.js';

const service = createProjectDataService();
// Fictional model families: route choice lists whatever the Skill's Default Model List names.
const defaultModels = {
  formatVersion: 2,
  generationTypes: {
    image: [],
    imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }, { provider: 'globex', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['acme'] },
      { model: 'acme-restyle', name: 'Acme Restyle', providers: [{ provider: 'acme', route: 'route/acme-restyle', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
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
  await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'ACME_API_KEY=test-key\n');
  await service.createMovieProject({ homeDir, projectName: 'movie', title: 'Route choice fixture' });
});

afterAll(async () => {
  if (root) {
    await fs.rm(root, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  await fs.writeFile(defaultModelList, JSON.stringify(defaultModels));
  await service.updateGenerationTypeSettings({ homeDir, projectName: 'movie', generationType: 'imageEdit', provider: 'acme', model: null, chooseRouteBeforeGenerating: true });
});

async function describeImageEdit(suggested?: { provider: string; model: string }, providerAvailability: ProviderAvailabilityReader = createLocalProviderAvailabilityReader({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG })) {
  return (await describeRouteChoice({ homeDir, projectName: 'movie', purpose: 'image.edit', generationType: 'imageEdit', defaultModelList, suggested, providerAvailability })).options;
}

describe('describeRouteChoice', () => {
  it('lists the generation type providers with key status and preselects the generation type recommendation', async () => {
    await expect(describeImageEdit()).resolves.toEqual({
      generationType: 'imageEdit',
      generationTypeLabel: 'Image Editing',
      purpose: 'image.edit',
      chooseRouteBeforeGenerating: true,
      preselected: { provider: 'acme', model: 'acme-retouch' },
      providers: [
        { provider: 'acme', label: 'Acme', available: true, reason: 'key-saved', models: [
          { key: 'acme-retouch', name: 'Acme Retouch', recommended: true },
          { key: 'acme-restyle', name: 'Acme Restyle', recommended: false },
        ] },
        { provider: 'globex', label: 'Globex', available: false, reason: 'key-missing', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] },
        { provider: 'codex', label: 'Codex (built-in)', available: true, reason: 'built-in', models: [{ key: 'acme-host-edit', name: 'Acme Host Edit', recommended: true }] },
      ],
    });
  });

  it('preselects the saved generation type model, or a suggestion on a provider with a key', async () => {
    await service.updateGenerationTypeSettings({ homeDir, projectName: 'movie', generationType: 'imageEdit', model: { key: 'acme-restyle', name: 'Acme Restyle' } });
    expect((await describeImageEdit()).preselected).toEqual({ provider: 'acme', model: 'acme-restyle' });
    expect((await describeImageEdit({ provider: 'codex', model: 'acme-host-edit' })).preselected).toEqual({ provider: 'codex', model: 'acme-host-edit' });
    expect((await describeImageEdit({ provider: 'globex', model: 'acme-retouch' })).preselected).toEqual({ provider: 'acme', model: 'acme-restyle' });
  });

  it('preselects nothing when no route is suggested or saved, even with an available provider', async () => {
    const { settings } = await service.readProjectSettings({ homeDir, projectName: 'movie' });
    await service.replaceProjectSettings({ homeDir, projectName: 'movie', settings: {
      ...settings,
      generation: { ...settings.generation, imageEdit: { ...settings.generation.imageEdit, provider: null, model: null, chooseRouteBeforeGenerating: true } },
    } });
    expect((await describeImageEdit()).preselected).toBeNull();
    expect((await describeImageEdit({ provider: 'acme', model: 'acme-retouch' })).preselected).toEqual({ provider: 'acme', model: 'acme-retouch' });
  });

  it('reads the current list file each time', async () => {
    await describeImageEdit();
    await fs.writeFile(defaultModelList, JSON.stringify({ ...defaultModels, generationTypes: { ...defaultModels.generationTypes, imageEdit: [defaultModels.generationTypes.imageEdit[2]] } }));
    expect((await describeImageEdit()).providers.map((option) => option.provider)).toEqual(['codex']);
  });

  it('rejects a purpose outside the named generation type', async () => {
    await expect(describeRouteChoice({ homeDir, projectName: 'movie', purpose: 'cast.profile', generationType: 'imageEdit', defaultModelList, providerAvailability: createLocalProviderAvailabilityReader({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG }) }))
      .rejects.toMatchObject({ code: 'ROUTE_CHOICE001' });
  });

  it('F1: offers the providers Renku Cloud reaches through the AI app and the host built-in, and preselects only an available route', async () => {
    const detail = { lowest: {}, mid: {}, highest: {} };
    await fs.writeFile(defaultModelList, JSON.stringify({ ...defaultModels, generationTypes: { ...defaultModels.generationTypes, imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme-desk', route: 'route/acme-retouch', detail }, { provider: 'acme-mcp', route: 'route/acme-retouch', detail }], recommendedFor: ['acme-desk'] },
      defaultModels.generationTypes.imageEdit[2],
    ] } }));
    const cloud: ProviderAvailabilityReader = {
      read: async () => [
        { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['image'], available: false, reason: 'not-in-cloud' },
        { provider: 'acme-mcp', label: 'Acme MCP', mediaKinds: ['image'], available: true, reason: 'through-ai-app' },
      ],
    };
    await service.updateGenerationTypeSettings({ homeDir, projectName: 'movie', generationType: 'imageEdit', provider: 'acme-desk', model: null });

    const options = await describeImageEdit(undefined, cloud);

    expect(options.providers.map(({ provider, label, available, reason }) => ({ provider, label, available, reason }))).toEqual([
      { provider: 'acme-desk', label: 'Acme Desk', available: false, reason: 'not-in-cloud' },
      { provider: 'acme-mcp', label: 'Acme MCP', available: true, reason: 'through-ai-app' },
      { provider: 'codex', label: 'Codex (built-in)', available: true, reason: 'built-in' },
    ]);
    // The saved provider is not offered in Renku Cloud, so nothing is preselected until the agent suggests an available route.
    expect(options.preselected).toBeNull();
    expect((await describeImageEdit({ provider: 'acme-mcp', model: 'acme-retouch' }, cloud)).preselected).toEqual({ provider: 'acme-mcp', model: 'acme-retouch' });
  });

  it('F1: offers Codex built-in only when the command runs for Codex, or where the AI app is not known', async () => {
    const offered = async (aiApp: string | undefined) => {
      if (aiApp !== undefined) {
        vi.stubEnv('RENKU_AI_APP', aiApp);
      }
      try {
        return (await describeImageEdit({ provider: 'codex', model: 'acme-host-edit' })).providers.map((option) => option.provider);
      } finally {
        vi.unstubAllEnvs();
      }
    };

    expect(await offered('codex')).toEqual(['acme', 'globex', 'codex']);
    expect(await offered(undefined)).toEqual(['acme', 'globex', 'codex']);
    expect(await offered('other')).toEqual(['acme', 'globex']);
    vi.stubEnv('RENKU_AI_APP', 'other');
    try {
      // The suggestion names a provider this AI app is not offered, so the generation type's own provider is preselected.
      expect((await describeImageEdit({ provider: 'codex', model: 'acme-host-edit' })).preselected).toEqual({ provider: 'acme', model: 'acme-retouch' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('fails clearly when the list names a provider this runtime does not know', async () => {
    await fs.writeFile(defaultModelList, JSON.stringify({ ...defaultModels, generationTypes: { ...defaultModels.generationTypes, imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme-unknown', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
    ] } }));
    await expect(describeImageEdit()).rejects.toMatchObject({ code: 'ROUTE_CHOICE002' });
  });
});
