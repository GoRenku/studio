import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDefaultModelList } from '@gorenku/studio-core/server';
import { createFakeCostEstimator } from '../testing/fake-cost-estimator.js';
import { CASTING_DEFAULT_MODELS, createCastingFixture, type CastingFixture } from '../testing/casting-fixture.js';
import type { CastingRound, CastingRoundConsumeResult } from './contracts.js';

const estimator = createFakeCostEstimator(0.05);
const NO_DEFAULTS = { candidateRoutes: [], characterSheetRoutes: [], candidateDetail: 'lowest', characterSheetDetail: 'highest' } as const;
let fixture: CastingFixture;

beforeAll(async () => {
  fixture = await createCastingFixture({ estimator });
});

afterAll(async () => {
  await fixture?.close();
});

async function open(input: Record<string, unknown> = {}): Promise<CastingRound> {
  return (await fixture.call<{ round: CastingRound }>('casting.round.open', {
    project: 'movie', subject: { kind: 'look', lookId: fixture.looks.young.id }, brief: ['A girl of about 16', 'Neutral backdrop'], defaultModelList: fixture.defaultModelList, ...input,
  })).round;
}

describe('Casting round panel', () => {
  beforeEach(async () => {
    estimator.calls.length = 0;
    await fixture.service.setCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie', casting: NO_DEFAULTS });
    await fixture.service.updateGenerationTypeSettings({ homeDir: fixture.homeDir, projectName: 'movie', generationType: 'image', provider: 'acme', model: null, chooseRouteBeforeGenerating: true });
  });

  it('exposes respond only to the app and open and consume to the model', async () => {
    const tools = (await fixture.client.listTools()).tools.filter((tool) => tool.name.startsWith('casting.round.'));
    expect(Object.fromEntries(tools.map((tool) => [tool.name, (tool._meta?.ui as { visibility?: string[] }).visibility]))).toEqual({
      'casting.round.open': ['model'],
      'casting.round.respond': ['app'],
      'casting.round.consume': ['model'],
    });
  });

  it('offers one option per model with its providers with saved keys and per-image prices', async () => {
    const round = await open();
    expect(round.castMember.name).toBe('Ana Komnene');
    expect(round.subject).toEqual({ kind: 'look', look: { id: fixture.looks.young.id, name: 'Young' } });
    expect(round.initialDetail).toBe('lowest');
    expect(round.options.map((option) => [option.model.key, option.providers.map((entry) => [entry.provider, entry.estimates.lowest.state])])).toEqual([
      ['acme-portrait', [['acme', 'computed'], ['initech', 'computed']]],
      ['acme-faces', [['acme', 'computed']]],
      ['acme-host-image', [['codex', 'hostPlanUsage']]],
    ]);
    expect(round.options[0]).toMatchObject({ providers: [{ providerLabel: expect.any(String), estimates: { lowest: { amountUsd: 0.05 }, highest: { amountUsd: 0.05 } } }, {}] });
    expect(estimator.calls).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: 'acme', model: 'route/acme-portrait', fields: { size: 'small' }, requestSha256: null }),
      expect.objectContaining({ provider: 'acme', model: 'route/acme-portrait', fields: { size: 'large' }, requestSha256: null }),
      expect.objectContaining({ provider: 'initech', model: 'route/acme-portrait', requestSha256: null }),
      expect.objectContaining({ provider: 'acme', model: 'route/acme-faces', requestSha256: null }),
    ]));
    expect(round.options[0]!.providers[1]!.estimates.mid.amountUsd).toBe(0.05);
    expect(round.maxConcurrentGenerations).toBeGreaterThan(0);
  });

  it('lists the image generation type provider first for each model', async () => {
    await fixture.service.updateGenerationTypeSettings({ homeDir: fixture.homeDir, projectName: 'movie', generationType: 'image', provider: 'initech' });
    const round = await open();
    expect(round.options[0]!.providers.map((entry) => entry.provider)).toEqual(['initech', 'acme']);
    expect(round.preselected).toEqual([{ provider: 'initech', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 10 }]);
  });

  it('preselects the image generation type default with the whole default total', async () => {
    const round = await open();
    expect(round.preselected).toEqual([{ provider: 'acme', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 10 }]);
    expect(round.initialTotal).toBe(10);
  });

  it('preselects the casting defaults, and the agent suggestion over them', async () => {
    await fixture.service.setCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie', casting: { ...NO_DEFAULTS, candidateRoutes: [{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 3 }], candidateDetail: 'mid' } });
    const fromDefaults = await open();
    expect(fromDefaults.preselected).toEqual([{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 3 }]);
    expect(fromDefaults.initialDetail).toBe('mid');
    const suggested = await open({ suggested: [{ provider: 'codex', model: { key: 'acme-host-image', name: 'Acme Host Image' }, count: 6 }] });
    expect(suggested.preselected).toEqual([{ provider: 'codex', model: { key: 'acme-host-image', name: 'Acme Host Image' }, count: 6 }]);
    expect(suggested.initialTotal).toBe(6);
  });

  it('fails clearly when the Default Model List file is missing', async () => {
    const failure = await fixture.callError('casting.round.open', { project: 'movie', subject: { kind: 'look', lookId: fixture.looks.young.id }, brief: ['Brief'], defaultModelList: `${fixture.defaultModelList}.missing` });
    expect(failure.error.code).toBe('DEFAULT_MODELS003');
  });

  it('K4: reads the Default Model List of the bundled skills from a skill: reference', async () => {
    const skillsRoot = path.join(await fs.realpath(fixture.root), 'bundled');
    const bundled = path.join(skillsRoot, 'skills', 'media-producer', 'references', 'default-models.json');
    await fs.mkdir(path.dirname(bundled), { recursive: true });
    await fs.writeFile(bundled, JSON.stringify(CASTING_DEFAULT_MODELS));
    vi.stubEnv('RENKU_SKILLS_ROOT', skillsRoot);
    try {
      const round = await open({ defaultModelList: 'skill:media-producer/references/default-models.json' });
      expect(round.options.map((option) => option.model.key)).toEqual(['acme-portrait', 'acme-faces', 'acme-host-image']);
      expect(await readDefaultModelList({ homeDir: fixture.homeDir })).toMatchObject({ state: 'linked', file: 'skill:media-producer/references/default-models.json' });
      const outside = await fixture.callError('casting.round.open', { project: 'movie', subject: { kind: 'look', lookId: fixture.looks.young.id }, brief: ['Brief'], defaultModelList: 'skill:media-producer/../../../default-models.json' });
      expect(outside.error.code).toBe('CORE_SKILL_REFERENCE_OUTSIDE_SKILL');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('records one generate answer, saves defaults only when asked and is consumed once', async () => {
    const round = await open();
    const routes = [
      { provider: 'acme', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 4 },
      { provider: 'codex', model: { key: 'acme-host-image', name: 'Acme Host Image' }, count: 2 },
    ];
    const answered = (await fixture.call<{ round: CastingRound }>('casting.round.respond', {
      panelId: round.panelId, choice: { kind: 'generate', routes, maxConcurrentGenerations: 3, detail: 'mid' }, saveAsDefaults: false,
    })).round;
    expect(answered.answer).toEqual({ kind: 'generate', routes, maxConcurrentGenerations: 3, detail: 'mid', estimatedCost: { amount: 0.2, currency: 'USD' }, defaultsSaved: false });
    expect((await fixture.service.showCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie' })).casting.candidateRoutes).toEqual([]);
    expect((await fixture.callError('casting.round.respond', { panelId: round.panelId, choice: { kind: 'canceled' }, saveAsDefaults: false })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');

    const consumed = await fixture.call<CastingRoundConsumeResult>('casting.round.consume', { panelId: round.panelId });
    expect(consumed).toEqual({ status: 'generate', panelId: round.panelId, subject: { kind: 'look', lookId: fixture.looks.young.id }, routes, maxConcurrentGenerations: 3, detail: 'mid', referenceAssetFileIds: [], estimatedCost: { amount: 0.2, currency: 'USD' } });
    expect(await fixture.call<CastingRoundConsumeResult>('casting.round.consume', { panelId: round.panelId })).toEqual({ status: 'alreadyConsumed', panelId: round.panelId });
  });

  it('writes the casting defaults and candidate detail through Core when the save box is ticked, keeping the sheet detail', async () => {
    await fixture.service.setCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie', casting: { ...NO_DEFAULTS, characterSheetDetail: 'mid' } });
    const round = await open();
    const routes = [{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 5 }];
    const answered = (await fixture.call<{ round: CastingRound }>('casting.round.respond', {
      panelId: round.panelId, choice: { kind: 'generate', routes, maxConcurrentGenerations: 2, detail: 'highest' }, saveAsDefaults: true,
    })).round;
    expect(answered.answer).toMatchObject({ estimatedCost: { amount: 0.25, currency: 'USD' }, defaultsSaved: true });
    expect((await fixture.service.showCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie' })).casting).toEqual({ ...NO_DEFAULTS, candidateRoutes: routes, candidateDetail: 'highest', characterSheetDetail: 'mid' });
  });

  it('rejects providers that do not offer a model and a model listed twice', async () => {
    const round = await open();
    const failure = await fixture.callError('casting.round.respond', {
      panelId: round.panelId,
      choice: { kind: 'generate', maxConcurrentGenerations: 2, detail: 'lowest', routes: [
        { provider: 'initech', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 1 },
        { provider: 'acme', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 1 },
        { provider: 'initech', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 1 },
      ] },
      saveAsDefaults: false,
    });
    expect(failure.error.code).toBe('CODEX_CASTING_ROUND_INVALID');
    expect(failure.issues).toHaveLength(2);
  });

  it('reports cancel once and refuses consume before an answer', async () => {
    const round = await open();
    expect((await fixture.callError('casting.round.consume', { panelId: round.panelId })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');
    await fixture.call('casting.round.respond', { panelId: round.panelId, choice: { kind: 'canceled' }, saveAsDefaults: true });
    expect(await fixture.call<CastingRoundConsumeResult>('casting.round.consume', { panelId: round.panelId })).toEqual({ status: 'canceled', panelId: round.panelId });
    expect((await fixture.service.showCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie' })).casting.candidateRoutes).toEqual([]);
  });

  it('serves identity references as panel media', async () => {
    const roundId = await fixture.createRound({ kind: 'castLook', id: fixture.looks.young.id });
    const candidate = await fixture.importCandidate(roundId, 'acme-portrait');
    const round = await open({ references: [candidate.id] });
    expect(round.references).toHaveLength(1);
    const media = await fixture.client.readResource({ uri: round.references[0]!.imageUri });
    expect(media.contents[0]).toMatchObject({ blob: expect.any(String) });
    const state = await fixture.client.readResource({ uri: `renku-casting-round://${round.panelId}` });
    expect(JSON.parse((state.contents[0] as { text: string }).text)).toMatchObject({ panelId: round.panelId, revision: 1, answer: null });
  });

  describe('for costumes', () => {
    let costumeIds: string[];
    let castCandidateId: string;

    beforeAll(async () => {
      const older = fixture.looks.older.id;
      const wardrobe = await fixture.service.writeCastWardrobePlan({
        homeDir: fixture.homeDir, projectName: 'movie',
        document: {
          kind: 'castWardrobePlan', castMemberId: fixture.castMemberId,
          costumes: [
            { name: 'Court dress', lookId: older, wardrobe: ['Purple silk'], continuityNotes: [], sceneIds: [fixture.sceneIds[1]!] },
            { name: 'Riding coat', lookId: older, wardrobe: ['Wool coat'], continuityNotes: [], sceneIds: [fixture.sceneIds[2]!] },
            { name: 'Nightgown', lookId: fixture.looks.young.id, wardrobe: ['Linen'], continuityNotes: [], sceneIds: [] },
          ],
        },
      });
      costumeIds = wardrobe.costumes.map((costume) => costume.id);
      const castRound = await fixture.createRound({ kind: 'castLook', id: older });
      castCandidateId = (await fixture.importCandidate(castRound, 'acme-portrait')).id;
      await fixture.service.selectAssetFile({ homeDir: fixture.homeDir, projectName: 'movie', target: { kind: 'castLook', id: older }, assetFileId: castCandidateId });
      const sheetRound = await fixture.createRound({ kind: 'castCostume', id: costumeIds[0]! });
      await fixture.importSheet(sheetRound, 'acme-portrait');
    });

    const openCostumes = (ids: string[], input: Record<string, unknown> = {}) => open({ subject: { kind: 'costumes', costumeIds: ids }, ...input });

    it('opens on the sheet defaults with the Look\'s cast candidate as the identity reference', async () => {
      const round = await openCostumes(costumeIds.slice(0, 2));
      expect(round.subject).toMatchObject({
        kind: 'costumes',
        look: { id: fixture.looks.older.id, name: 'Older' },
        costumes: [
          { id: costumeIds[0], name: 'Court dress', sceneIds: [fixture.sceneIds[1]], sheetCount: 1, picked: false },
          { id: costumeIds[1], name: 'Riding coat', sheetCount: 0, picked: false },
        ],
      });
      expect(round.references.map((reference) => reference.assetFileId)).toEqual([castCandidateId]);
      expect(round.initialDetail).toBe('highest');
      expect(round.preselected).toEqual([{ provider: 'acme', model: { key: 'acme-portrait', name: 'Acme Portrait' }, count: 2 }]);
      expect(round.initialTotal).toBe(2);

      await fixture.service.setCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie', casting: { ...NO_DEFAULTS, characterSheetRoutes: [{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 1 }] } });
      expect((await openCostumes([costumeIds[1]!])).preselected).toEqual([{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 1 }]);
    });

    it('refuses costumes of different Looks and repeated costumes', async () => {
      expect((await fixture.callError('casting.round.open', { project: 'movie', subject: { kind: 'costumes', costumeIds: [costumeIds[0], costumeIds[2]] }, brief: ['Brief'], defaultModelList: fixture.defaultModelList })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');
      expect((await fixture.callError('casting.round.open', { project: 'movie', subject: { kind: 'costumes', costumeIds: [costumeIds[0], costumeIds[0]] }, brief: ['Brief'], defaultModelList: fixture.defaultModelList })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');
    });

    it('prices every ticked costume, saves only the sheet defaults and consumes one round per costume', async () => {
      const round = await openCostumes(costumeIds.slice(0, 2));
      const routes = [{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 2 }];
      const choice = { kind: 'generate', routes, maxConcurrentGenerations: 2, detail: 'mid' };
      expect((await fixture.callError('casting.round.respond', { panelId: round.panelId, choice, saveAsDefaults: false })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');
      expect((await fixture.callError('casting.round.respond', { panelId: round.panelId, choice: { ...choice, costumeIds: [costumeIds[2]] }, saveAsDefaults: false })).error.code).toBe('CODEX_CASTING_ROUND_INVALID');
      const answered = (await fixture.call<{ round: CastingRound }>('casting.round.respond', {
        panelId: round.panelId, choice: { ...choice, costumeIds: [costumeIds[1], costumeIds[0]] }, saveAsDefaults: true,
      })).round;
      expect(answered.answer).toMatchObject({ costumeIds: costumeIds.slice(0, 2), estimatedCost: { amount: 0.2, currency: 'USD' }, defaultsSaved: true });
      expect((await fixture.service.showCastingSettings({ homeDir: fixture.homeDir, projectName: 'movie' })).casting).toEqual({ ...NO_DEFAULTS, characterSheetRoutes: routes, characterSheetDetail: 'mid' });
      expect(await fixture.call<CastingRoundConsumeResult>('casting.round.consume', { panelId: round.panelId })).toEqual({
        status: 'generate', panelId: round.panelId, subject: { kind: 'costumes', costumeIds: costumeIds.slice(0, 2) }, routes,
        maxConcurrentGenerations: 2, detail: 'mid', referenceAssetFileIds: [castCandidateId], estimatedCost: { amount: 0.1, currency: 'USD' },
      });
    });

    it('refuses costumes on a Look answer', async () => {
      const round = await open();
      const failure = await fixture.callError('casting.round.respond', {
        panelId: round.panelId, choice: { kind: 'generate', routes: [{ provider: 'acme', model: { key: 'acme-faces', name: 'Acme Faces' }, count: 1 }], maxConcurrentGenerations: 1, detail: 'lowest', costumeIds: [costumeIds[0]] }, saveAsDefaults: false,
      });
      expect(failure.error.code).toBe('CODEX_CASTING_ROUND_INVALID');
    });
  });
});
