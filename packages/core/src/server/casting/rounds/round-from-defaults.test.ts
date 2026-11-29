import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CastingRoute, CastingSettings } from '../../../client/casting/model.js';
import type { GenerationCostEstimate } from '../../../client/generation-cost-estimate.js';
import { linkDefaultModelList } from '../../default-models/index.js';
import { createProjectDataService } from '../../project-data-service.js';
import type { CastingRoundImageEstimator } from '../../project-data-service-contracts.js';
import { openCurrentProject } from '../../project-selection/index.js';
import { createSampleMovieProject, writeConfig } from '../../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../../testing/fictional-provider-catalog.js';

const MEHMED = 'cast_test0002';
const DETAIL = { lowest: { image_size: 'square' }, mid: { image_size: 'landscape' }, highest: { image_size: 'portrait' } };
const STILL: CastingRoute = { provider: 'acme', model: { key: 'acme-still', name: 'Acme Still' }, count: 3 };
const SKETCH: CastingRoute = { provider: 'acme', model: { key: 'acme-sketch', name: 'Acme Sketch' }, count: 2 };

describe('casting rounds from the casting defaults', () => {
  let homeDir: string;
  let sceneIds: string[];
  let projectData = createProjectDataService();
  let estimates: Parameters<CastingRoundImageEstimator['estimate']>[0][];

  /** Prices one image by route: the still route has a saved price, the sketch route has none. */
  const estimator: CastingRoundImageEstimator = {
    async estimate(input) {
      estimates.push(input);
      return input.model === 'still-route'
        ? estimate({ state: 'computed', amountUsd: 0.04 })
        : estimate({ state: 'missingPrice', amountUsd: null });
    },
  };

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-casting-defaults-test-'));
    estimates = [];
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    projectData = createProjectDataService();
    const created = await createSampleMovieProject({ homeDir, projectData });
    if (!created) {
      throw new Error('Expected a sample Project.');
    }
    await openCurrentProject({ projectName: 'constantinople', homeDir });
    await projectData.applyScreenplayOperations({
      projectName: 'constantinople',
      homeDir,
      operations: [{ operation: 'scene.add', scene: { key: 'harbor', heading: 'EXT. HARBOR - DAY', blocks: [] }, structureEntryKey: 'harbor-entry', placement: { at: 'end' } }],
    });
    sceneIds = (await projectData.readScreenplayStructure({ projectName: 'constantinople', homeDir })).screenplay.scenes.map((scene) => scene.id);
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'image.png'), 'image');
  });

  async function linkModelList() {
    const file = path.join(homeDir, 'default-models.json');
    await fs.writeFile(file, JSON.stringify({
      formatVersion: 2,
      generationTypes: {
        image: [
          { model: 'acme-still', name: 'Acme Still', providers: [{ provider: 'acme', route: 'still-route', detail: DETAIL }], recommendedFor: ['acme'] },
          { model: 'acme-sketch', name: 'Acme Sketch', providers: [{ provider: 'acme', route: 'sketch-route', detail: DETAIL }], recommendedFor: [] },
        ],
        imageEdit: [],
        video: [],
        audio: [],
      },
    }));
    await linkDefaultModelList({ file, homeDir });
  }

  async function saveDefaults(casting: Partial<CastingSettings>) {
    const current = await projectData.showCastingSettings({ homeDir });
    await projectData.setCastingSettings({ homeDir, casting: { ...current.casting, ...casting } });
  }

  async function writeLook() {
    const report = await projectData.writeCastLooksPlan({
      homeDir,
      document: { kind: 'castLooksPlan', castMemberId: MEHMED, looks: [{ name: 'Older', sceneIds: [sceneIds[0]!] }] },
    });
    return report.looks[0]!;
  }

  it('F17: a Look round from the defaults has the saved models, counts and concurrency, no references and the estimate at the saved detail', async () => {
    await linkModelList();
    await saveDefaults({ candidateRoutes: [STILL], candidateDetail: 'mid' });
    const look = await writeLook();

    const report = await projectData.createCastingRoundFromDefaults({ projectName: 'constantinople', homeDir, subject: { kind: 'castLook', id: look.id }, estimator });

    expect(report.detail).toBe('mid');
    expect(report.round).toMatchObject({
      number: 1,
      subject: { kind: 'castLook', id: look.id },
      routes: [STILL],
      maxConcurrentGenerations: 5,
      referenceAssetFileIds: [],
      estimatedCost: { amount: 0.12, currency: 'USD' },
    });
    expect(estimates).toEqual([{ homeDir, provider: 'acme', model: 'still-route', fields: DETAIL.mid, requestSha256: null }]);
  });

  it('F17: a round from the defaults equals the round the same defaults give as a document', async () => {
    await linkModelList();
    await saveDefaults({ candidateRoutes: [STILL], candidateDetail: 'lowest' });
    const look = await writeLook();

    const fromDefaults = (await projectData.createCastingRoundFromDefaults({ homeDir, subject: { kind: 'castLook', id: look.id }, estimator })).round;
    const written = (await projectData.createCastingRound({
      homeDir,
      document: {
        kind: 'castingRoundCreate',
        subject: { kind: 'castLook', id: look.id },
        routes: [STILL],
        maxConcurrentGenerations: 5,
        referenceAssetFileIds: [],
        estimatedCost: { amount: 0.12, currency: 'USD' },
      },
    })).round;

    const comparable = ({ id: _id, number: _number, createdAt: _createdAt, ...round }: typeof written) => round;
    expect(comparable(fromDefaults)).toEqual(comparable(written));
  });

  it('F17: a costume round starts from its Look\'s cast candidate at the character sheet detail', async () => {
    await linkModelList();
    await saveDefaults({ candidateRoutes: [STILL], characterSheetRoutes: [{ ...STILL, count: 1 }], characterSheetDetail: 'highest' });
    const look = await writeLook();
    const wardrobe = await projectData.writeCastWardrobePlan({
      homeDir,
      document: { kind: 'castWardrobePlan', castMemberId: MEHMED, costumes: [{ name: 'Armour', lookId: look.id, wardrobe: ['Plate'], continuityNotes: [], sceneIds: [sceneIds[0]!] }] },
    });
    const costume = { kind: 'castCostume' as const, id: wardrobe.costumes[0]!.id };
    await expect(projectData.createCastingRoundFromDefaults({ homeDir, subject: costume, estimator }))
      .rejects.toMatchObject({ code: 'CASTING_ROUND_LOOK_NOT_CAST' });

    const lookRound = (await projectData.createCastingRoundFromDefaults({ homeDir, subject: { kind: 'castLook', id: look.id }, estimator })).round;
    const candidate = await projectData.attachGenerationMedia({
      homeDir, purpose: 'cast.casting-candidate', target: { kind: 'castingRound', id: lookRound.id },
      sourceProjectRelativePath: 'tmp/image.png', castingModelKey: 'acme-still',
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    await projectData.selectAssetFile({ projectName: 'constantinople', homeDir, target: { kind: 'castLook', id: look.id }, assetFileId: candidate.assetFile.id });

    const report = await projectData.createCastingRoundFromDefaults({ homeDir, subject: costume, estimator });

    expect(report.detail).toBe('highest');
    expect(report.round).toMatchObject({ subject: costume, routes: [{ ...STILL, count: 1 }], referenceAssetFileIds: [candidate.assetFile.id], estimatedCost: { amount: 0.04, currency: 'USD' } });
    expect(estimates.at(-1)).toMatchObject({ model: 'still-route', fields: DETAIL.highest });
  });

  it('stores no estimate when a saved model has no price', async () => {
    await linkModelList();
    await saveDefaults({ candidateRoutes: [STILL, SKETCH] });
    const look = await writeLook();

    const report = await projectData.createCastingRoundFromDefaults({ homeDir, subject: { kind: 'castLook', id: look.id }, estimator });

    expect(report.round).toMatchObject({ routes: [STILL, SKETCH], estimatedCost: null });
  });

  it('fails without saved models, without a linked list, and for every saved model the list does not offer', async () => {
    const look = await writeLook();
    const subject = { kind: 'castLook' as const, id: look.id };
    await expect(projectData.createCastingRoundFromDefaults({ homeDir, subject, estimator }))
      .rejects.toMatchObject({ code: 'CASTING_ROUND_DEFAULTS_EMPTY' });

    await saveDefaults({ candidateRoutes: [STILL, { ...SKETCH, provider: 'beta' }, { ...STILL, model: { key: 'gone', name: 'Gone' } }] });
    await expect(projectData.createCastingRoundFromDefaults({ homeDir, subject, estimator }))
      .rejects.toMatchObject({ code: 'DEFAULT_MODELS004' });

    await linkModelList();
    await expect(projectData.createCastingRoundFromDefaults({ homeDir, subject, estimator })).rejects.toMatchObject({
      code: 'CASTING_ROUND_DEFAULT_ROUTE_NOT_LISTED',
      issues: [
        expect.objectContaining({ location: expect.objectContaining({ path: ['casting', 'routes', '1'] }) }),
        expect.objectContaining({ location: expect.objectContaining({ path: ['casting', 'routes', '2'] }) }),
      ],
    });
    expect(estimates).toEqual([]);
    expect((await projectData.showCastingLook({ homeDir, lookId: look.id })).rounds).toEqual([]);
  });
});

function estimate(value: Pick<GenerationCostEstimate, 'state' | 'amountUsd'>): GenerationCostEstimate {
  return { ...value, basis: 'Fictional price', observedAt: null, sourceUrl: null, notes: [], requestSha256: null };
}
