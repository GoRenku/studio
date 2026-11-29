import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MediaPurpose, ProjectRelativePath } from '../../client/index.js';
import { createDeterministicIdGenerator } from '../entity-ids.js';
import { createProjectDataService } from '../project-data-service.js';
import { recordCodexPluginInstallation } from '../installation/codex-plugin.js';
import { resolveRenkuConfigPath } from '../config/paths.js';
import { createTestAssetFileFixture } from '../testing/asset-fixture-helpers.js';
import { createCostumeSheetRound, createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { mediaGenerationOutputGuidance } from './purpose-registry.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';

describe('media generation context', () => {
  let homeDir: string;
  let projectData = createProjectDataService();

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-media-context-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    projectData = createProjectDataService();
  });

  it('reads the current global review preference on each context request', async () => {
    await projectData.createMovieProject({ homeDir, projectName: 'review-policy', title: 'Review policy' });
    const input = { homeDir, projectName: 'review-policy', purpose: 'project.cover', target: { kind: 'project', id: 'project' } } as const;
    const first = await projectData.readMediaGenerationContext(input);
    expect(first.workflowPolicy.codexGenerationReviewDisplayMode).toBe('inline');
    expect(first.workflowPolicy.generationType).toBe('image');
    expect(first.workflowPolicy.codexPluginInstalled).toBe(false);
    await recordCodexPluginInstallation(true, { homeDir });
    const configPath = resolveRenkuConfigPath({ homeDir });
    await fs.appendFile(configPath, 'codexGenerationReviewDisplayMode: fullscreen\n');
    const second = await projectData.readMediaGenerationContext(input);
    expect(second.workflowPolicy.codexPluginInstalled).toBe(true);
    expect(second.workflowPolicy.codexGenerationReviewDisplayMode).toBe('fullscreen');
    expect(second.workflowPolicy.askBeforeGenerating).toBe(first.workflowPolicy.askBeforeGenerating);
  });

  it('suggests the cast pictures and picked sheets for a profile, and nothing of another owner', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const castPath = 'tmp/mehmed-sheet.png' as ProjectRelativePath;
    const locationPath = 'tmp/chamber-sheet.png' as ProjectRelativePath;
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, castPath), 'cast');
    await fs.writeFile(path.join(created.projectPath, locationPath), 'location');
    const rounds = await createCostumeSheetRound({
      projectData, homeDir, projectName: 'constantinople', castMemberId: 'cast_test0002', sourceProjectRelativePath: castPath,
    });
    const importSheet = (select: boolean) => projectData.attachGenerationMedia({
      homeDir, purpose: 'cast.character-sheet', target: { kind: 'castingRound', id: rounds.sheetRoundId },
      sourceProjectRelativePath: castPath, castingModelKey: rounds.modelKey, select,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    const picked = await importSheet(true);
    const other = await importSheet(false);
    const unrelatedAssetFile = await createTestAssetFileFixture({
      projectName: 'constantinople',
      homeDir,
      owner: { kind: 'location', id: 'location_test0001' },
      type: 'location_sheet',
      mediaKind: 'image',
      title: 'Council chamber continuity',
      projectRelativePath: locationPath,
    });
    const casting = await projectData.readCastCastingResource({ projectName: 'constantinople', homeDir, castMemberId: 'cast_test0002' });
    const castPicture = casting.looks[0]!.castCandidateAssetFileId;

    const report = await projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'cast.profile',
      target: { kind: 'castMember', id: 'cast_test0002' },
    });
    const identity = report.suggestedReferences.find((group) => group.id === 'cast-identity');
    const continuity = report.suggestedReferences.find((group) => group.id === 'cast-continuity');

    expect(report.targetContext).toMatchObject({
      kind: 'castMember',
      castMember: { id: 'cast_test0002', name: 'Mehmed II' },
    });
    expect(identity?.candidates).toEqual([
      expect.objectContaining({ assetFileId: castPicture, isWorkflowSelected: true }),
    ]);
    expect(continuity?.candidates).toEqual([
      expect.objectContaining({ assetFileId: picked.assetFile.id, available: true, isDisplaySelected: true }),
    ]);
    const suggested = report.suggestedReferences.flatMap((group) => group.candidates.map((candidate) => candidate.assetFileId));
    expect(suggested).not.toContain(other.assetFile.id);
    expect(suggested).not.toContain(unrelatedAssetFile.id);
    expect(report).not.toHaveProperty('provider');
    expect(report).not.toHaveProperty('model');
    expect(report).not.toHaveProperty('request');
  });

  it('resolves an exact Scene Beats revision and returns requested Beats in canonical order', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople',
      homeDir,
    });
    const scene = screenplay.screenplay.scenes[0]!;
    const blockId = scene.blocks[0]!.id;
    const revision = await projectData.createSceneBeatsRevision({
      homeDir,
      idGenerator: createDeterministicIdGenerator(),
      document: {
        sceneId: scene.id,
        beats: [
          beat('Opening', blockId),
          beat('Decision', blockId),
          beat('Aftermath', blockId),
        ],
      },
    });

    const report = await projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'scene.storyboard-sheet',
      target: { kind: 'scene', id: scene.id },
      sceneStoryboardScope: {
        sceneBeatsRevisionId: revision.activeRevisionId,
        beatIds: ['beat_test0003', 'beat_test0001'],
      },
    });

    expect(report.targetContext).toMatchObject({
      kind: 'scene',
      selectedBeatIds: ['beat_test0001', 'beat_test0003'],
    });
    if (report.targetContext.kind !== 'scene') {
      throw new Error('Expected Scene context.');
    }
    expect(report.targetContext.castMembers).toEqual(expect.arrayContaining([
      expect.objectContaining({ castMember: expect.objectContaining({ id: 'cast_test0002' }) }),
    ]));
    expect(report.targetContext.locations).toEqual(expect.arrayContaining([
      expect.objectContaining({ location: expect.objectContaining({ id: 'location_test0001' }) }),
    ]));
    expect(report.suggestedReferences.filter((group) => group.id === 'beat-storyboard'))
      .toHaveLength(2);
  });

  it('fails only for invalid identity or exact scope while reporting missing creative context', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople',
      homeDir,
    });
    const sceneId = screenplay.screenplay.scenes[0]!.id;

    await expect(projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'cast.profile',
      target: { kind: 'location', id: 'location_test0001' },
    })).rejects.toMatchObject({ code: 'CORE_GENERATION_TARGET_INVALID' });
    await expect(projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'project.cover',
      target: { kind: 'project', id: 'not-project' },
    })).rejects.toMatchObject({ code: 'CORE_GENERATION_TARGET_INVALID' });
    await expect(projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'project.cover',
      target: { kind: 'project', id: 'project' },
      sceneStoryboardScope: { beatIds: [] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID' });
    await expect(projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'scene.storyboard-sheet',
      target: { kind: 'scene', id: sceneId },
      sceneStoryboardScope: { sceneBeatsRevisionId: 'scene_beats_revision_missing', beatIds: [] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID' });
    await expect(projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'scene.storyboard-sheet',
      target: { kind: 'scene', id: sceneId },
      sceneStoryboardScope: { beatIds: ['beat_missing'] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID' });

    const report = await projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'scene.storyboard-sheet',
      target: { kind: 'scene', id: sceneId },
    });
    expect(report.valid).toBe(true);
    expect(report.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'CORE_MEDIA_GENERATION_CONTEXT_GAP' }),
    ]));
  });

  it('A3: several targets of one purpose read in one call, in order, each as its own read answers', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const targets = [
      { kind: 'castMember', id: 'cast_test0002' },
      { kind: 'castMember', id: 'cast_test0001' },
    ] as const;

    const { contexts } = await projectData.readMediaGenerationContexts({ homeDir, purpose: 'cast.profile', targets: [...targets] });

    expect(contexts).toEqual([
      await projectData.readMediaGenerationContext({ homeDir, purpose: 'cast.profile', target: targets[0] }),
      await projectData.readMediaGenerationContext({ homeDir, purpose: 'cast.profile', target: targets[1] }),
    ]);
  });

  it('A4: chosen sections keep the envelope and those sections\' keys only', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const target = { kind: 'location', id: 'location_test0001' } as const;
    const full = await projectData.readMediaGenerationContext({ homeDir, purpose: 'location.sheet', target });

    const { contexts: [slice] } = await projectData.readMediaGenerationContexts({
      homeDir, purpose: 'location.sheet', targets: [target], sections: ['target-context', 'workflow-policy'],
    });

    expect(slice).toEqual({
      valid: true,
      project: full.project,
      purpose: 'location.sheet',
      target,
      workflowPolicy: full.workflowPolicy,
      targetContext: full.targetContext,
      warnings: full.warnings,
    });
  });

  it('refuses a Scene Beats revision or Beat scope with several targets, and a read with no target', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const screenplay = await projectData.readScreenplayStructure({ projectName: 'constantinople', homeDir });
    const targets = screenplay.screenplay.scenes.slice(0, 2).map((scene) => ({ kind: 'scene' as const, id: scene.id }));

    await expect(projectData.readMediaGenerationContexts({
      homeDir, purpose: 'scene.storyboard-sheet', targets, sceneStoryboardScope: { beatIds: ['beat_test0001'] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID' });
    await expect(projectData.readMediaGenerationContexts({
      homeDir, purpose: 'scene.storyboard-sheet', targets, sceneStoryboardScope: { sceneBeatsRevisionId: 'scene_beats_revision_1', beatIds: [] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID' });
    await expect(projectData.readMediaGenerationContexts({
      homeDir, purpose: 'scene.storyboard-sheet', targets, sceneStoryboardScope: { beatIds: [] },
    })).resolves.toMatchObject({ contexts: targets.map((target) => ({ target })) });
    await expect(projectData.readMediaGenerationContexts({
      homeDir, purpose: 'cast.profile', targets: [],
    })).rejects.toMatchObject({ code: 'CORE_GENERATION_TARGET_INVALID' });
  });

  it('keeps Shot and Shot Plan evidence scoped to the exact owning plan', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople',
      homeDir,
    });
    const sceneId = screenplay.screenplay.scenes[0]!.id;
    const plan = await projectData.createShotPlan({
      type: 'shot-list',
      projectName: 'constantinople',
      homeDir,
      sceneId,
      title: 'Primary plan',
      coverage: null,
      shots: [
        { title: 'Wide', description: 'Wide.', brief: {} },
        { title: 'Close', description: 'Close.', brief: {} },
      ],
    });
    const otherPlan = await projectData.createShotPlan({
      type: 'shot-list',
      projectName: 'constantinople',
      homeDir,
      sceneId,
      title: 'Other plan',
      coverage: null,
      shots: [],
    });
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'first.png'), 'first');
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'other.png'), 'other');
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'shot.png'), 'shot');
    const provenance = {
      provider: 'acme',
      model: 'provider/model',
      mediaKind: 'image' as const,
      prompt: 'Exact authored prompt.',
      request: { prompt: 'Exact authored prompt.' },
    };
    const firstFrame = await projectData.attachGenerationMedia({
      projectName: 'constantinople',
      homeDir,
      purpose: 'shot-plan.video-first-frame',
      target: { kind: 'shotPlan', id: plan.shotPlan.id },
      sourceProjectRelativePath: 'tmp/first.png',
      generationProvenance: provenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    const otherFrame = await projectData.attachGenerationMedia({
      projectName: 'constantinople',
      homeDir,
      purpose: 'shot-plan.video-first-frame',
      target: { kind: 'shotPlan', id: otherPlan.shotPlan.id },
      sourceProjectRelativePath: 'tmp/other.png',
      generationProvenance: provenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    const selectedShotImage = await projectData.attachGenerationMedia({
      projectName: 'constantinople',
      homeDir,
      purpose: 'shot.image',
      target: { kind: 'shot', id: plan.shotPlan.shots[0]!.id },
      sourceProjectRelativePath: 'tmp/shot.png',
      select: true,
      generationProvenance: provenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });

    const lastFrameContext = await projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'shot-plan.video-last-frame',
      target: { kind: 'shotPlan', id: plan.shotPlan.id },
    });
    const firstFrameGroup = lastFrameContext.suggestedReferences
      .find((group) => group.role === 'first-frame');
    expect(firstFrameGroup?.candidates.map((candidate) => candidate.assetFileId))
      .toEqual([firstFrame.assetFile.id]);
    expect(firstFrameGroup?.candidates.map((candidate) => candidate.assetFileId))
      .not.toContain(otherFrame.assetFile.id);
    expect(firstFrameGroup?.candidates[0]).not.toHaveProperty('generationProvenance');
    if (lastFrameContext.targetContext.kind === 'shotPlan') {
      expect(lastFrameContext.targetContext.shotPlan.shots[0]?.imageAssetFileIds).toContain(selectedShotImage.assetFile.id);
      expect(lastFrameContext.assetFiles.find((assetFile) => assetFile.id === selectedShotImage.assetFile.id)).not.toHaveProperty('generationProvenance');
    }

    const shotContext = await projectData.readMediaGenerationContext({
      homeDir,
      purpose: 'shot.image',
      target: { kind: 'shot', id: plan.shotPlan.shots[1]!.id },
    });
    expect(shotContext.targetContext).toMatchObject({
      kind: 'shot',
      shotPlan: { id: plan.shotPlan.id },
      sceneContext: { scene: { id: sceneId } },
    });
    if (shotContext.targetContext.kind === 'shot') {
      expect(shotContext.targetContext.shotId).toBe(plan.shotPlan.shots[1]!.id);
      expect(shotContext.assetFiles.find((assetFile) => assetFile.id === selectedShotImage.assetFile.id)).not.toHaveProperty('generationProvenance');
    }
    expect(shotContext.suggestedReferences
      .find((group) => group.role === 'shot-image')?.candidates)
      .toEqual([expect.objectContaining({
        assetFileId: selectedShotImage.assetFile.id,
        isDisplaySelected: true,
      })]);

    for (const purpose of [
      'shot-plan.video-generation',
      'shot-plan.video-first-frame',
      'shot-plan.video-last-frame',
      'shot-plan.video-storyboard',
      'shot-plan.video-reference',
    ] as const) {
      await expect(projectData.readMediaGenerationContext({
        homeDir,
        purpose,
        target: { kind: 'shotPlan', id: plan.shotPlan.id },
      })).resolves.toMatchObject({ purpose, targetContext: { kind: 'shotPlan' } });
    }
  });

  it('projects every non-Shot target family through the shared contract', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await projectData.applyPropOperations({
      homeDir,
      document: {
        kind: 'propOperations',
        operations: [{
          operation: 'prop.add',
          prop: { key: 'map', handle: 'map', name: 'Siege map' },
        }],
      },
      idGenerator: createDeterministicIdGenerator(),
    });
    const production = await projectData.writeProductionLookbook({
      homeDir,
      document: productionLookbookDocument(),
    });
    const storyboard = await projectData.writeStoryboardLookbook({
      homeDir,
      document: storyboardLookbookDocument(),
    });
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    const sourcePath = 'tmp/source.png' as ProjectRelativePath;
    await fs.writeFile(path.join(created.projectPath, sourcePath), 'source');
    const sourceAssetFile = await createTestAssetFileFixture({
      projectName: 'constantinople',
      homeDir,
      owner: { kind: 'castMember', id: 'cast_test0002' },
      type: 'profile_image',
      mediaKind: 'image',
      title: 'Source portrait',
      projectRelativePath: sourcePath,
    });
    const videoSourcePath = 'tmp/source.mp4' as ProjectRelativePath;
    await fs.writeFile(path.join(created.projectPath, videoSourcePath), 'video source');
    const videoSourceAssetFile = await createTestAssetFileFixture({
      projectName: 'constantinople',
      homeDir,
      owner: { kind: 'castMember', id: 'cast_test0002' },
      type: 'rehearsal_video',
      mediaKind: 'video',
      title: 'Source video',
      projectRelativePath: videoSourcePath,
    });
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople',
      homeDir,
    });
    const imageCreateShotPlan = await projectData.createShotPlan({
      type: 'shot-list',
      homeDir,
      sceneId: screenplay.screenplay.scenes[0]!.id,
      title: 'Image Create references',
      coverage: null,
      shots: [],
    });
    const casting = await createCostumeSheetRound({ projectData, homeDir, projectName: 'constantinople', castMemberId: 'cast_test0002', sourceProjectRelativePath: sourcePath });
    const cases = [
      ['image.create', { kind: 'shotPlan', id: imageCreateShotPlan.shotPlan.id }, 'shotPlan'],
      ['image.edit', { kind: 'assetFile', assetFileId: sourceAssetFile.id }, 'assetFile'],
      ['video.edit', { kind: 'assetFile', assetFileId: videoSourceAssetFile.id }, 'assetFile'],
      ['project.cover', { kind: 'project', id: 'project' }, 'project'],
      ['lookbook.image', { kind: 'lookbook', id: production.lookbook.id }, 'lookbook'],
      ['lookbook.video-sheet', { kind: 'lookbook', id: production.lookbook.id }, 'lookbook'],
      ['lookbook.storyboard-sheet', { kind: 'lookbook', id: storyboard.lookbook.id }, 'lookbook'],
      ['cast.casting-candidate', { kind: 'castingRound', id: casting.castingRoundId }, 'castingRound'],
      ['cast.character-sheet', { kind: 'castingRound', id: casting.sheetRoundId }, 'characterSheetRound'],
      ['cast.profile', { kind: 'castMember', id: 'cast_test0002' }, 'castMember'],
      ['cast.voice-sample', { kind: 'castMember', id: 'cast_test0002' }, 'castMember'],
      ['location.sheet', { kind: 'location', id: 'location_test0001' }, 'location'],
      ['location.hero', { kind: 'location', id: 'location_test0001' }, 'location'],
      ['prop.sheet', { kind: 'prop', id: 'prop_test0001' }, 'prop'],
      ['prop.hero', { kind: 'prop', id: 'prop_test0001' }, 'prop'],
      ['scene.storyboard-sheet', { kind: 'scene', id: screenplay.screenplay.scenes[0]!.id }, 'scene'],
    ] as const;

    for (const [purpose, target, contextKind] of cases) {
      const report = await projectData.readMediaGenerationContext({
        homeDir,
        purpose,
        target,
      });
      expect(report).toMatchObject({
        valid: true,
        purpose,
        workflowPolicy: { enableProviderPromptExpansion: true },
        targetContext: { kind: contextKind },
      });
      const context = report.targetContext;
      expect(new Set(report.assetFiles.map((assetFile) => assetFile.id)).size).toBe(report.assetFiles.length);
      for (const group of report.suggestedReferences) {
        for (const candidate of group.candidates) {
          const assetFile = report.assetFiles.find((entry) => entry.id === candidate.assetFileId);
          expect(assetFile?.id === candidate.assetFileId).toBe(true);
        }
      }
      if (context.kind === 'assetFile') {
        expect(report.assetFiles.find((assetFile) => assetFile.id === context.assetFileId)).not.toHaveProperty('generationProvenance');
      } else if (context.kind === 'castMember' || context.kind === 'location' || context.kind === 'prop') {
        context.assetFileIds.forEach((id) => expect(report.assetFiles.find((assetFile) => assetFile.id === id)).not.toHaveProperty('generationProvenance'));
      }
    }
  });

  it('omits prior recipes throughout the briefing while preserving resource history and voice identity', async () => {
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp/source.png'), 'image');
    await fs.writeFile(path.join(created.projectPath, 'tmp/sample.mp3'), 'audio');
    const provenance = {
      provider: 'external-provider', model: 'image-model', mediaKind: 'image' as const,
      prompt: 'Earlier request.', request: { prompt: 'Earlier request.' },
    };
    const production = await projectData.writeProductionLookbook({ homeDir, document: productionLookbookDocument() });
    const casting = await createCostumeSheetRound({ projectData, homeDir, projectName: 'constantinople', castMemberId: 'cast_test0002', sourceProjectRelativePath: 'tmp/source.png' });
    const targets = [
      ['cast.character-sheet', { kind: 'castingRound', id: casting.sheetRoundId }],
      ['location.sheet', { kind: 'location', id: 'location_test0001' }],
      ['lookbook.image', { kind: 'lookbook', id: production.lookbook.id }],
      ['lookbook.video-sheet', { kind: 'lookbook', id: production.lookbook.id }],
    ] as const;
    const assetFiles = [];
    for (const [purpose, target] of targets) {
      assetFiles.push(await projectData.attachGenerationMedia({
        homeDir, purpose, target, sourceProjectRelativePath: 'tmp/source.png', title: 'Reference image',
        generationProvenance: provenance,
        ...(purpose === 'lookbook.image' ? { select: true } : {}),
        ...(purpose === 'cast.character-sheet' ? { castingModelKey: casting.modelKey } : {}),
        providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      }));
    }
    const voiceIdentity = { provider: 'external-provider', voiceId: 'voice-1', generationProvenance: 'opaque identity field' };
    const voice = await projectData.attachCastVoice({
      homeDir,
      document: {
        kind: 'castVoiceFileAttachment', castMemberId: 'cast_test0002', name: 'dialogue', purpose: 'Dialogue',
        voiceIdentity,
        sample: { sourceProjectRelativePath: 'tmp/sample.mp3' as ProjectRelativePath, title: 'Sample', generationProvenance: { ...provenance, mediaKind: 'audio' } },
      },
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    for (const [purpose, target] of targets) {
      const report = await projectData.readMediaGenerationContext({ homeDir, purpose, target });
      for (const lookbook of report.visualLanguage) {
        for (const media of [...lookbook.images, ...lookbook.sheets]) {
          expect(report.assetFiles.find((assetFile) => assetFile.id === media.assetFileId)).not.toHaveProperty('generationProvenance');
        }
      }
      for (const group of report.suggestedReferences) {
        for (const candidate of group.candidates) {
          expect(candidate).not.toHaveProperty('generationProvenance');
        }
      }
      if (report.targetContext.kind === 'castMember') {
        expect(report.targetContext.voices[0]?.voiceIdentity).toEqual(voiceIdentity);
        expect(report.assetFiles.find((assetFile) => assetFile.id === voice.voice.sample.id)).not.toHaveProperty('generationProvenance');
        expect(report.assetFiles[0]).not.toHaveProperty('generationProvenance');
      } else if (report.targetContext.kind === 'location') {
        expect(report.assetFiles[0]).not.toHaveProperty('generationProvenance');
      } else if (report.targetContext.kind === 'lookbook') {
        expect(report.visualLanguage[0]?.images[0]?.assetFileId).toBeDefined();
        expect(report.visualLanguage[0]?.sheets[0]?.assetFileId).toBeDefined();
        expect(report.visualLanguage[0]?.lookbook).toEqual(production.lookbook);
      }
    }
    const source = assetFiles[0]!.assetFile;
    const screenplay = await projectData.readScreenplayStructure({ homeDir, projectName: 'constantinople' });
    const scene = screenplay.screenplay.scenes[0]!;
    await projectData.applyScreenplayOperations({
      homeDir, projectName: 'constantinople',
      operations: [
        { operation: 'scene.update', scene: { id: scene.id, heading: scene.heading, title: scene.title, blocks: [...scene.blocks,
          { key: 'spoken-line', type: 'dialogue', characterName: 'MEHMED', extensions: [],
            parts: [{ key: 'speech', type: 'speech', text: 'Current dialogue.' }] },
        ] } },
        { operation: 'reference.add', reference: { key: 'speaker',
          subject: { type: 'castMember', id: 'cast_test0002' },
          target: { type: 'dialogueCue', scene: { id: scene.id }, turn: { key: 'spoken-line' } }, role: 'speaker' } },
      ],
    });
    const sceneReport = await projectData.readMediaGenerationContext({
      homeDir, purpose: 'scene.storyboard-sheet', target: { kind: 'scene', id: screenplay.screenplay.scenes[0]!.id },
    });
    if (sceneReport.targetContext.kind === 'scene') {
      const context = sceneReport.targetContext;
      expect(context.castMembers.flatMap((member) => member.assetFileIds).length).toBeGreaterThan(0);
      for (const subject of [...context.castMembers, ...context.locations, ...context.props]) {
        subject.assetFileIds.forEach((id) => expect(sceneReport.assetFiles.find((assetFile) => assetFile.id === id)).not.toHaveProperty('generationProvenance'));
      }
      const sceneVoices = Object.values(context.castVoicesByCastMemberId).flat();
      expect(sceneVoices.find((sample) => sample.id === voice.voice.id)?.voiceIdentity).toEqual(voiceIdentity);
      sceneVoices.forEach((sample) => expect(sceneReport.assetFiles.find((assetFile) => assetFile.id === sample.sampleAssetFileId)).not.toHaveProperty('generationProvenance'));
    }
    const edit = await projectData.readMediaGenerationContext({ homeDir, purpose: 'image.edit', target: { kind: 'assetFile', assetFileId: source.id } });
    const { generationProvenance: saved, ...expected } = source;
    expect(edit.targetContext).toEqual({ kind: 'assetFile', assetFileId: expected.id });
    expect(edit.assetFiles).toEqual([expected]);
    expect(saved).toEqual(provenance);
    const page = await projectData.listAssetFilePage({ homeDir, projectName: 'constantinople', owner: source.owner, includeGenerationProvenance: true });
    expect(page.items.find((assetFile) => assetFile.id === source.id)?.generationProvenance).toEqual(provenance);
    const fullLookbook = await projectData.readProductionLookbook({ homeDir });
    expect(fullLookbook.images[0]?.assetFile.generationProvenance).toEqual(provenance);
    expect(fullLookbook.sheets[0]?.assetFile.generationProvenance).toEqual(provenance);
    const department = await projectData.readLocationContext({ homeDir, locationId: 'location_test0001' });
    expect(department.activeLookbook?.selectedImage?.assetFile.generationProvenance).toEqual(provenance);
    expect(voice.voice.sample.generationProvenance).toEqual({ ...provenance, mediaKind: 'audio' });
  });

  it('defines the complete purpose-level output guidance without provider fields', () => {
    const expected: Record<MediaPurpose, [string | null, 'medium' | 'high' | null]> = {
      'image.create': [null, null],
      'image.edit': [null, null],
      'video.edit': [null, null],
      'project.cover': ['16:9', 'medium'],
      'shot-plan.video-generation': [null, null],
      'shot-plan.video-first-frame': [null, null],
      'shot-plan.video-last-frame': [null, null],
      'shot-plan.video-storyboard': [null, null],
      'shot-plan.video-reference': [null, null],
      'lookbook.image': ['2.39:1', 'medium'],
      'lookbook.video-sheet': ['4:3', 'high'],
      'lookbook.storyboard-sheet': ['4:3', 'high'],
      'cast.casting-candidate': ['4:3', 'medium'],
      'cast.character-sheet': ['16:9', 'high'],
      'cast.profile': ['1:1', 'medium'],
      'cast.voice-sample': [null, null],
      'shot-plan.dialogue-audio': [null, null],
      'location.sheet': ['16:9', 'high'],
      'location.hero': ['16:9', 'medium'],
      'prop.sheet': ['16:9', 'high'],
      'prop.hero': ['16:9', 'medium'],
      'scene.storyboard-sheet': [null, 'high'],
      'shot.image': ['2.39:1', 'high'],
    };

    expect(Object.fromEntries(Object.keys(expected).map((purpose) => {
      const guidance = mediaGenerationOutputGuidance(purpose as MediaPurpose, '2.39:1');
      return [purpose, [guidance.aspectRatio?.value ?? null, guidance.quality?.value ?? null]];
    }))).toEqual(expected);
  });
});

/** Gives cast_test0002 one Look with one costume and one casting round. */
function beat(title: string, screenplayBlockId: string) {
  return {
    title,
    description: `${title} image description.`,
    narrativeDevelopment: `${title} advances the scene.`,
    narrativePurpose: `${title} has a clear purpose.`,
    screenplayBlockIds: [screenplayBlockId],
    castMemberIds: ['cast_test0002'],
    locationIds: ['location_test0001'],
    propIds: [],
  };
}

function productionLookbookDocument() {
  return {
    kind: 'productionLookbook' as const,
    productionLookbook: {
      name: 'Production Language',
      thesis: { statement: 'Held monumental frames.', principles: ['Keep scale legible.'] },
      palette: {
        description: 'Stone and ember.',
        colors: [{ hex: '#8A6437', name: 'Worked bronze', meaning: 'Engineered force.' }],
        observations: [],
      },
      toneMood: { tone: 'severe', moodTags: ['monumental'], description: 'Restrained pressure.' },
      composition: {
        description: 'Stable axes.',
        patterns: [{ name: 'Held center', description: 'Keep mass legible.' }],
      },
      lighting: {
        description: 'Low sun and fire.',
        patterns: [{ name: 'Ember edge', description: 'Use fire as a narrow accent.' }],
      },
      texture: { description: 'Stone and smoke.', observations: [] },
      camera: {
        description: 'Measured movement.',
        movement: [{ name: 'Slow push', description: 'Move only as decisions harden.' }],
        motion: [{ name: 'Held weight', description: 'Let labor remain deliberate.' }],
        framing: [{ name: 'Human scale', description: 'Keep bodies small against masonry.' }],
      },
    },
    sourceInspirationFolderIds: [],
  };
}

function storyboardLookbookDocument() {
  return {
    kind: 'storyboardLookbook' as const,
    storyboardLookbook: {
      name: 'Storyboard Language',
      styleBrief: { text: 'Loose graphite frames.' },
      lineAndFinish: { text: 'Visible construction lines.' },
      valueAndAccent: { text: 'Gray wash with ochre accents.' },
      guardrails: { text: 'Avoid final-film polish.' },
    },
    sourceInspirationFolderIds: [],
  };
}
