import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { createProjectDataService, initRenkuConfig, type ProviderCatalog } from '@gorenku/studio-core/server';
import { createFakeCostEstimator } from '../testing/fake-cost-estimator.js';
import { createCodexServer } from '../server.js';
import type { RouteChooser, RouteConsumeResult } from './contracts.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { testPanelRuntime } from '../testing/panel-runtime.js';

const service = createProjectDataService();
/** The fictional providers, plus a second image provider whose key is not saved. */
const providerCatalog: ProviderCatalog = [
  ...FICTIONAL_PROVIDER_CATALOG,
  { id: 'initech', label: 'Initech', environmentVariable: 'INITECH_API_KEY', mediaKinds: ['image'], temporaryMediaHosts: [] },
];
// Fictional model families: the runtime lists whatever the Skill's Default Model List names.
const defaultModels = {
  formatVersion: 2,
  generationTypes: {
    image: [],
    imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }, { provider: 'initech', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: ['acme'] },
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
let client: Client;
let server: ReturnType<typeof createCodexServer>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-route-choice-'));
  homeDir = path.join(root, 'home');
  defaultModelList = path.join(root, 'default-models.json');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'ACME_API_KEY=test-key\n');
  await service.createMovieProject({ homeDir, projectName: 'movie', title: 'Route choice fixture' });
  const html = path.join(root, 'app.html');
  await fs.writeFile(html, '<!doctype html><html><body>Panel</body></html>');
  server = createCodexServer({ version: 'test', generationReviewHtml: html, dialogueDirectionHtml: html, imageEditHtml: html, imageEditTargetChooserHtml: html, previsVideoChooserHtml: html, routeChooserHtml: html, castingRoundHtml: html, castingBoardHtml: html, castingWardrobeHtml: html, costEstimator: createFakeCostEstimator(), homeDir, ...testPanelRuntime(homeDir, providerCatalog) });
  client = new Client({ name: 'codex-mcp-client', version: '1.0.0' }, { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [RESOURCE_MIME_TYPE] } } } as never });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client?.close();
  await server?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function writeDefaultModels(value: unknown): Promise<void> {
  await fs.writeFile(defaultModelList, JSON.stringify(value));
}

async function call<T>(name: string, input: Record<string, unknown>): Promise<T> {
  const result = await client.callTool({ name, arguments: input });
  if (result.isError) throw Object.assign(new Error(JSON.stringify(result.structuredContent)), { structuredContent: result.structuredContent });
  return result.structuredContent as T;
}

async function callError(name: string, input: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: input });
  expect(result.isError).toBe(true);
  return result.structuredContent as { error: { code: string; message: string } };
}

async function choose(input: Record<string, unknown> = {}): Promise<RouteChooser> {
  return (await call<{ chooser: RouteChooser }>('generation.route.choose', { project: 'movie', purpose: 'image.edit', generationType: 'imageEdit', defaultModelList, ...input })).chooser;
}

async function generationTypeSettings() {
  return (await service.readProjectSettings({ homeDir, projectName: 'movie' })).settings.generation.imageEdit;
}

describe('Route Chooser', () => {
  beforeEach(async () => {
    await service.updateGenerationTypeSettings({ homeDir, projectName: 'movie', generationType: 'imageEdit', provider: 'acme', model: null, chooseRouteBeforeGenerating: true });
  });

  it('fails clearly when the Default Model List file is missing', async () => {
    expect((await callError('generation.route.choose', { project: 'movie', purpose: 'image.edit', generationType: 'imageEdit', defaultModelList })).error.code).toBe('DEFAULT_MODELS003');
  });

  it('exposes respond only to the app and the other tools to the model', async () => {
    await writeDefaultModels(defaultModels);
    const tools = (await client.listTools()).tools.filter((tool) => tool.name.startsWith('generation.route'));
    const visibility = Object.fromEntries(tools.map((tool) => [tool.name, (tool._meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility]));
    expect(visibility).toEqual({
      'generation.route.choose': ['model'],
      'generation.route.respond': ['app'],
      'generation.route.consume': ['model'],
    });
  });

  it('lists providers with key status and preselects the generation type recommendation', async () => {
    const chooser = await choose();
    expect(chooser).toMatchObject({
      generationType: 'imageEdit',
      generationTypeLabel: 'Image Editing',
      purpose: 'image.edit',
      chooseRouteBeforeGenerating: true,
      answer: null,
      preselected: { provider: 'acme', model: 'acme-retouch' },
      providers: [
        { provider: 'acme', label: 'Acme', available: true, reason: 'key-saved', models: [
          { key: 'acme-retouch', name: 'Acme Retouch', recommended: true },
          { key: 'acme-restyle', name: 'Acme Restyle', recommended: false },
        ] },
        { provider: 'initech', label: 'Initech', available: false, reason: 'key-missing', models: [{ key: 'acme-retouch', name: 'Acme Retouch', recommended: false }] },
        { provider: 'codex', label: 'Codex (built-in)', available: true, reason: 'built-in', models: [{ key: 'acme-host-edit', name: 'Acme Host Edit', recommended: true }] },
      ],
    });
  });

  it('preselects the saved generation type model or an offered suggestion', async () => {
    await service.updateGenerationTypeSettings({ homeDir, projectName: 'movie', generationType: 'imageEdit', model: { key: 'acme-restyle', name: 'Acme Restyle' } });
    expect((await choose()).preselected).toEqual({ provider: 'acme', model: 'acme-restyle' });
    expect((await choose({ suggested: { provider: 'codex', model: 'acme-host-edit' } })).preselected).toEqual({ provider: 'codex', model: 'acme-host-edit' });
    expect((await choose({ suggested: { provider: 'initech', model: 'acme-retouch' } })).preselected).toEqual({ provider: 'acme', model: 'acme-restyle' });
  });

  it('rejects a purpose outside the named generation type', async () => {
    expect((await callError('generation.route.choose', { project: 'movie', purpose: 'cast.profile', generationType: 'imageEdit', defaultModelList })).error.code).toBe('ROUTE_CHOICE001');
  });

  it('records one choice, consumes it once, and leaves settings unchanged without the toggles', async () => {
    const chooser = await choose();
    expect((await callError('generation.route.consume', { choiceId: chooser.choiceId })).error.code).toBe('CODEX_ROUTE_CHOICE_INVALID');
    expect((await callError('generation.route.respond', { choiceId: chooser.choiceId, choice: { kind: 'chosen', provider: 'initech', model: 'acme-retouch' }, saveAsProjectDefault: false, chooseRouteBeforeGenerating: true })).error.code).toBe('CODEX_ROUTE_CHOICE_INVALID');
    const answered = (await call<{ chooser: RouteChooser }>('generation.route.respond', { choiceId: chooser.choiceId, choice: { kind: 'chosen', provider: 'codex', model: 'acme-host-edit' }, saveAsProjectDefault: false, chooseRouteBeforeGenerating: true })).chooser;
    expect(answered.answer).toEqual({ kind: 'chosen', provider: 'codex', model: 'acme-host-edit' });
    expect((await callError('generation.route.respond', { choiceId: chooser.choiceId, choice: { kind: 'canceled' }, saveAsProjectDefault: false, chooseRouteBeforeGenerating: true })).error.code).toBe('CODEX_ROUTE_CHOICE_INVALID');
    expect(await call<RouteConsumeResult>('generation.route.consume', { choiceId: chooser.choiceId })).toEqual({
      status: 'chosen',
      choiceId: chooser.choiceId,
      chosen: { provider: 'codex', providerLabel: 'Codex (built-in)', model: { key: 'acme-host-edit', name: 'Acme Host Edit' } },
      generationTypeSettingsChanged: false,
    });
    expect(await call<RouteConsumeResult>('generation.route.consume', { choiceId: chooser.choiceId })).toEqual({ status: 'alreadyConsumed', choiceId: chooser.choiceId });
    expect(await generationTypeSettings()).toMatchObject({ provider: 'acme', model: null, chooseRouteBeforeGenerating: true });
  });

  it('saves the generation type default and stops asking only on a chosen answer', async () => {
    const chooser = await choose();
    await call('generation.route.respond', { choiceId: chooser.choiceId, choice: { kind: 'chosen', provider: 'codex', model: 'acme-host-edit' }, saveAsProjectDefault: true, chooseRouteBeforeGenerating: false });
    expect(await generationTypeSettings()).toMatchObject({ provider: 'codex', model: { key: 'acme-host-edit', name: 'Acme Host Edit' }, chooseRouteBeforeGenerating: false });
    expect(await call<RouteConsumeResult>('generation.route.consume', { choiceId: chooser.choiceId })).toMatchObject({ status: 'chosen', generationTypeSettingsChanged: true });
  });

  it('changes nothing when canceled, even with the toggles set', async () => {
    const chooser = await choose();
    await call('generation.route.respond', { choiceId: chooser.choiceId, choice: { kind: 'canceled' }, saveAsProjectDefault: true, chooseRouteBeforeGenerating: false });
    expect(await call<RouteConsumeResult>('generation.route.consume', { choiceId: chooser.choiceId })).toEqual({ status: 'canceled', choiceId: chooser.choiceId });
    expect(await generationTypeSettings()).toMatchObject({ provider: 'acme', model: null, chooseRouteBeforeGenerating: true });
  });

  it('fails clearly when the Default Model List names a provider this runtime does not know', async () => {
    await writeDefaultModels({ ...defaultModels, generationTypes: { ...defaultModels.generationTypes, imageEdit: [
      { model: 'acme-retouch', name: 'Acme Retouch', providers: [{ provider: 'acme-unknown', route: 'route/acme-retouch', detail: { lowest: {}, mid: {}, highest: {} } }], recommendedFor: [] },
    ] } });
    expect((await callError('generation.route.choose', { project: 'movie', purpose: 'image.edit', generationType: 'imageEdit', defaultModelList })).error.code).toBe('ROUTE_CHOICE002');
    await writeDefaultModels(defaultModels);
  });

  it('K4: reads the Default Model List of the bundled skills from a skill: reference', async () => {
    const skillsRoot = path.join(await fs.realpath(root), 'bundled');
    const bundled = path.join(skillsRoot, 'skills', 'media-producer', 'references', 'default-models.json');
    await fs.mkdir(path.dirname(bundled), { recursive: true });
    await fs.writeFile(bundled, JSON.stringify(defaultModels));
    try {
      expect((await callError('generation.route.choose', { project: 'movie', purpose: 'image.edit', generationType: 'imageEdit', defaultModelList: 'skill:media-producer/references/default-models.json' })).error.code)
        .toBe('CORE_SKILL_REFERENCE_UNAVAILABLE');
      vi.stubEnv('RENKU_SKILLS_ROOT', skillsRoot);
      expect((await choose({ defaultModelList: 'skill:media-producer/references/default-models.json' })).providers.map((option) => option.provider)).toEqual(['acme', 'initech', 'codex']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('shows an edit to the list file the next time it opens', async () => {
    await writeDefaultModels({ ...defaultModels, generationTypes: { ...defaultModels.generationTypes, imageEdit: [defaultModels.generationTypes.imageEdit[2]] } });
    expect((await choose()).providers.map((option) => option.provider)).toEqual(['codex']);
    await writeDefaultModels(defaultModels);
  });
});
