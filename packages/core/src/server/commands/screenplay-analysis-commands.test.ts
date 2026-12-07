import { openCurrentProject } from '../project-selection/index.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  ScreenplayAnalysis,
  ScreenplayAnalysisCritique,
} from '../../client/screenplay-analysis/index.js';
import type { Screenplay, ScreenplayInput } from '../../client/screenplay/index.js';
import { createDeterministicIdGenerator, createProjectDataService } from '../index.js';
import { validateScreenplayAnalysis } from '../screenplay-analysis/validation.js';
import { screenplayAnalysisMethod } from '../screenplay-analysis/eligibility.js';
import { createBlankMovieProject, writeConfig } from '../testing/project-data-fixtures.js';

describe('hierarchy-independent Screenplay Analysis', () => {
  let homeDir: string;
  let projectData = createProjectDataService();

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-screenplay-analysis-test-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    projectData = createProjectDataService();
  });

  it('validates analytical Acts and optional groups against flat canonical Scene order', () => {
    const screenplay = flatScreenplay();
    const result = validateScreenplayAnalysis({
      castMemberIds: CAST,
      analysis: validAnalysis(),
      screenplay,
    });
    expect(result).toMatchObject({ valid: true, issues: [] });
  });

  it('does not read organization Sections when validating analytical structure', () => {
    const flat = flatScreenplay();
    const organized = structuredClone(flat);
    organized.sections = [
      { id: 'section_sequence', type: 'sequence', title: 'A non-analytical grouping' },
    ];
    organized.structure = [
      {
        id: 'entry_sequence',
        content: { type: 'section', sectionId: 'section_sequence' },
        position: 0,
      },
      ...flat.structure.map((entry, position) => ({
        ...entry,
        parentSectionId: 'section_sequence',
        position,
      })),
    ];

    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: validAnalysis(), screenplay: flat }).valid).toBe(true);
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: validAnalysis(), screenplay: organized }).valid).toBe(true);
  });

  it('rejects incomplete Scene partitions, organizational fields, missing beats, scores, and unknown evidence Scenes', () => {
    const screenplay = flatScreenplay();

    const incomplete = validAnalysis();
    incomplete.actSegments[1]!.sceneIds = [];
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: incomplete, screenplay }).valid).toBe(false);

    const organizational = validAnalysis() as ScreenplayAnalysis & { acts?: unknown[] };
    organizational.acts = [];
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: organizational, screenplay }).valid).toBe(false);

    const missingBeat = validAnalysis();
    missingBeat.keyBeats = missingBeat.keyBeats.slice(0, 8);
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: missingBeat, screenplay }).valid).toBe(false);

    const scored = validAnalysis() as ScreenplayAnalysis & { criteria?: unknown[] };
    scored.criteria = [{ key: 'stakes', label: 'Stakes', description: 'How much can be lost.' }];
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: scored, screenplay }).valid).toBe(false);

    const missingTurn = validAnalysis();
    const { turn: _turn, ...withoutTurn } = missingTurn.sceneAnalyses[1]!;
    missingTurn.sceneAnalyses[1] = withoutTurn as ScreenplayAnalysis['sceneAnalyses'][number];
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: missingTurn, screenplay }).valid).toBe(false);

    const unknownEvidence = validAnalysis();
    unknownEvidence.sceneAnalyses[0]!.critique.evidence[0]!.sceneId = 'scene_missing';
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis: unknownEvidence, screenplay }).valid).toBe(false);
  });

  it('rejects a story line without a current Cast Member and audience questions out of order, collecting every issue', () => {
    const screenplay = flatScreenplay();
    const analysis = validAnalysis();
    analysis.storyLine.castMemberId = 'cast_missing';
    analysis.audienceQuestions = [
      { key: 'q1', question: 'Will the maker finish the gun?', isMain: false, raisedInSceneId: 'scene_three', answeredInSceneId: 'scene_one', answer: 'He finishes it first.' },
      { key: 'q1', question: 'Will the walls hold?', isMain: false, raisedInSceneId: 'scene_missing' },
      { key: 'q3', question: 'Who pays for the gun?', isMain: false, raisedInSceneId: 'scene_one', answer: 'The Sultan pays.' },
    ];
    const result = validateScreenplayAnalysis({ castMemberIds: CAST, analysis, screenplay });
    expect(result.valid).toBe(false);
    expect(result.issues.map((entry) => entry.message)).toEqual(expect.arrayContaining([
      'The story line must belong to a current Cast Member.',
      'Duplicate audience question key: q1.',
      'At least one audience question must be a main question.',
      'An audience question cannot be answered before the Scene that raises it.',
      'Screenplay Analysis references an unknown Scene.',
      'An audience question has an answer exactly when it names the Scene that answers it.',
    ]));
    expect(result.issues.every((entry) => entry.code === 'PROJECT_DATA330')).toBe(true);
  });

  it('accepts a question raised and answered in the same Scene, and one never answered', () => {
    const analysis = validAnalysis();
    analysis.audienceQuestions = [
      { key: 'q1', question: 'Will the maker finish the gun?', isMain: true, raisedInSceneId: 'scene_two', answeredInSceneId: 'scene_two', answer: 'He finishes it in the foundry.' },
      { key: 'q2', question: 'Does the maker regret it?', isMain: false, raisedInSceneId: 'scene_three' },
    ];
    expect(validateScreenplayAnalysis({ castMemberIds: CAST, analysis, screenplay: flatScreenplay() }).valid).toBe(true);
  });

  it('selects only flat or exactly-three-source-Act analysis and preserves source boundaries', () => {
    expect(screenplayAnalysisMethod(flatScreenplay())).toEqual({
      supported: true,
      model: 'threeAct',
      sourceActMode: 'flat',
    });
    const organized = threeActScreenplay();
    const method = screenplayAnalysisMethod(organized);
    expect(method).toMatchObject({
      supported: true,
      sourceActMode: 'sourceThreeAct',
      sourceActs: [
        { title: 'ACT ONE', sceneIds: ['scene_one'] },
        { title: 'ACT TWO', sceneIds: ['scene_two'] },
        { title: 'ACT THREE', sceneIds: ['scene_three'] },
      ],
    });
    for (const count of [1, 2, 4, 5, 6]) {
      const screenplay = threeActScreenplay();
      screenplay.sections = Array.from({ length: count }, (_, index) => ({
        id: `act_${index}`,
        type: 'act' as const,
        title: `ACT ${index + 1}`,
      }));
      expect(screenplayAnalysisMethod(screenplay)).toMatchObject({
        supported: false,
        sourceActCount: count,
        reason: expect.stringContaining('only the three-act method'),
      });
    }
    for (const sceneCount of [0, 1, 2]) {
      const screenplay = flatScreenplay();
      screenplay.scenes = screenplay.scenes.slice(0, sceneCount);
      screenplay.structure = screenplay.structure.slice(0, sceneCount);
      expect(screenplayAnalysisMethod(screenplay)).toMatchObject({
        supported: false,
        sourceActCount: 0,
        reason: expect.stringContaining(`requires at least three Scenes; this Screenplay has ${sceneCount}`),
      });
    }

    const emptySourceAct = threeActScreenplay();
    emptySourceAct.structure = emptySourceAct.structure.filter((entry) => (
      entry.parentSectionId !== 'act_three'
    ));
    expect(screenplayAnalysisMethod(emptySourceAct)).toMatchObject({
      supported: false,
      sourceActCount: 3,
      reason: expect.stringContaining('each of the three source Acts'),
    });

    const wrongBoundaries = validAnalysis();
    wrongBoundaries.actSegments[0]!.sceneIds = ['scene_one', 'scene_two'];
    wrongBoundaries.actSegments[1]!.sceneIds = ['scene_three'];
    const validation = validateScreenplayAnalysis({
      castMemberIds: CAST,
      analysis: wrongBoundaries,
      screenplay: organized,
      expectedActSceneIds: [['scene_one'], ['scene_two'], ['scene_three']],
    });
    expect(validation.valid).toBe(false);
    expect(validation.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ message: expect.stringContaining('source Act Scene membership') }),
    ]));
  });

  it('persists immutable history, active selection, and the Scene-first Story Arc resource', async () => {
    const created = await createBlankMovieProject({ homeDir, projectData });
    if (!created) {
      return;
    }
    await projectData.createScreenplay({
      projectName: created.projectName,
      homeDir,
      screenplay: flatScreenplayInput(),
      idGenerator: createDeterministicIdGenerator(),
    });
    await openCurrentProject({
      projectName: created.projectName,
      homeDir,
    });
    const screenplay = (await projectData.readScreenplayStructure({
      projectName: created.projectName,
      homeDir,
    })).screenplay;
    await expect(projectData.readScreenplayStatus({
      projectName: created.projectName,
      homeDir,
    })).resolves.toMatchObject({ sourceOwnership: 'renku' });
    const sceneIds = screenplay.scenes.map((scene) => scene.id);
    await expect(projectData.readScreenplayAnalysisContext({ homeDir })).resolves.toMatchObject({
      analysisMethod: { supported: true, model: 'threeAct', sourceActMode: 'flat' },
      activeAnalysisFreshness: 'current',
    });
    await expect(projectData.readScreenplayAnalysisContext({ homeDir })).resolves.not.toHaveProperty('defaultCriteria');
    const analysis = validAnalysis(sceneIds, await addMaker(projectData, homeDir));

    const analysisIds = createDeterministicIdGenerator();
    const first = await projectData.writeScreenplayAnalysis({
      homeDir,
      analysis,
      idGenerator: analysisIds,
    });
    const secondAnalysis = structuredClone(analysis);
    secondAnalysis.title = 'Second analysis';
    const second = await projectData.writeScreenplayAnalysis({
      homeDir,
      analysis: secondAnalysis,
      idGenerator: analysisIds,
    });

    const history = await projectData.listScreenplayAnalyses({
      homeDir,
    });
    expect(history.analyses).toHaveLength(2);
    expect(history.activeAnalysisId).toBe(second.activeAnalysisId);

    await projectData.setActiveScreenplayAnalysis({
      homeDir,
      analysisId: first.activeAnalysisId,
    });
    const active = await projectData.readScreenplayAnalysis({
      homeDir,
      active: true,
    });
    expect(active.analysis?.title).toBe(analysis.title);
    expect(active).toMatchObject({ freshness: 'current', needsRefresh: false, freshnessHelp: null });

    const storyArc = await projectData.readStoryArcResource({
      projectName: created.projectName,
      homeDir,
    });
    expect(storyArc.scenes.map((scene) => scene.id)).toEqual(sceneIds);
    expect(storyArc.activeAnalysis?.actSegments.flatMap((segment) => segment.sceneIds)).toEqual(sceneIds);
    expect(storyArc).not.toHaveProperty('acts');
    expect(storyArc.timeline?.scenes.map((scene) => scene.sceneId)).toEqual(sceneIds);
    expect(storyArc.timeline?.storyLine.castMemberName).toEqual(expect.any(String));
    expect(storyArc.timeline?.notes.length).toBeGreaterThan(0);

    await projectData.applyScreenplayOperations({
      projectName: created.projectName,
      homeDir,
      operations: [{ operation: 'scene.delete', scene: { id: sceneIds[0]! } }],
    });

    await expect(projectData.readScreenplayAnalysis({
      homeDir,
      analysisId: first.activeAnalysisId,
    })).resolves.toMatchObject({
      freshness: 'needsRefresh',
      needsRefresh: true,
      freshnessHelp: 'Screenplay changed since this analysis.',
      analysis: {
        actSegments: expect.arrayContaining([
          expect.objectContaining({ sceneIds: [sceneIds[0]] }),
        ]),
      },
    });
    await expect(projectData.listScreenplayAnalyses({ homeDir })).resolves.toMatchObject({
      analyses: expect.arrayContaining([
        expect.objectContaining({ id: first.activeAnalysisId }),
        expect.objectContaining({ id: second.activeAnalysisId }),
      ]),
    });
    await expect(projectData.readStoryArcResource({
      projectName: created.projectName,
      homeDir,
    })).resolves.toMatchObject({
      activeAnalysisFreshness: 'needsRefresh',
      needsRefresh: true,
      freshnessHelp: 'Screenplay changed since this analysis.',
      scenes: expect.not.arrayContaining([
        expect.objectContaining({ id: sceneIds[0] }),
      ]),
      timeline: {
        scenes: expect.not.arrayContaining([
          expect.objectContaining({ sceneId: sceneIds[0] }),
        ]),
      },
      activeAnalysis: {
        sceneAnalyses: expect.arrayContaining([
          expect.objectContaining({ sceneId: sceneIds[0] }),
        ]),
      },
    });
  });

  it('rejects unsupported source Act counts at the command boundary before writing', async () => {
    const created = await createBlankMovieProject({ homeDir, projectData, projectName: 'unsupported-analysis' });
    if (!created) {
      return;
    }
    const screenplay = flatScreenplayInput();
    screenplay.sections = [{ key: 'act-one', type: 'act', title: 'ONLY ACT' }];
    screenplay.structure = [
      {
        key: 'act-entry',
        content: { type: 'section', section: { key: 'act-one' } },
        position: 0,
      },
      ...['one', 'two', 'three'].map((suffix, position) => ({
        key: `entry-${suffix}`,
        parentSection: { key: 'act-one' },
        content: { type: 'scene' as const, scene: { key: `scene-${suffix}` } },
        position,
      })),
    ];
    await projectData.createScreenplay({
      projectName: created.projectName,
      homeDir,
      screenplay,
      idGenerator: createDeterministicIdGenerator(),
    });
    await openCurrentProject({ projectName: created.projectName, homeDir });
    const current = (await projectData.readScreenplayStructure({ projectName: created.projectName, homeDir })).screenplay;
    await expect(projectData.readScreenplayAnalysisContext({ homeDir })).resolves.toMatchObject({
      analysisMethod: {
        supported: false,
        sourceActCount: 1,
        reason: expect.stringContaining('only the three-act method'),
      },
    });
    await expect(projectData.writeScreenplayAnalysis({
      homeDir,
      analysis: validAnalysis(current.scenes.map((scene) => scene.id)),
    })).rejects.toMatchObject({ code: 'SCREENPLAY_ANALYSIS_THREE_ACT_UNSUPPORTED' });
    await expect(projectData.listScreenplayAnalyses({ homeDir })).resolves.toMatchObject({ analyses: [] });
  });

  it('rejects a flat Screenplay with fewer than three Scenes before writing', async () => {
    const created = await createBlankMovieProject({ homeDir, projectData, projectName: 'short-flat-analysis' });
    if (!created) {
      return;
    }
    const screenplay = flatScreenplayInput();
    screenplay.scenes = screenplay.scenes.slice(0, 2);
    screenplay.structure = screenplay.structure.slice(0, 2);
    await projectData.createScreenplay({
      projectName: created.projectName,
      homeDir,
      screenplay,
      idGenerator: createDeterministicIdGenerator(),
    });
    await openCurrentProject({ projectName: created.projectName, homeDir });
    await expect(projectData.readScreenplayAnalysisContext({ homeDir })).resolves.toMatchObject({
      analysisMethod: {
        supported: false,
        sourceActCount: 0,
        reason: expect.stringContaining('requires at least three Scenes; this Screenplay has 2'),
      },
    });
    await expect(projectData.writeScreenplayAnalysis({
      homeDir,
      analysis: validAnalysis(),
    })).rejects.toMatchObject({
      code: 'SCREENPLAY_ANALYSIS_THREE_ACT_UNSUPPORTED',
      suggestion: expect.stringContaining('at least three Scenes'),
    });
    await expect(projectData.listScreenplayAnalyses({ homeDir })).resolves.toMatchObject({ analyses: [] });
  });

  it('I2: reads context and analysis by production-number range, and validate answers without the analysis', async () => {
    const created = await createBlankMovieProject({ homeDir, projectData, projectName: 'ranged-analysis' });
    if (!created) {
      return;
    }
    await projectData.createScreenplay({
      projectName: created.projectName,
      homeDir,
      screenplay: flatScreenplayInput(),
      idGenerator: createDeterministicIdGenerator(),
    });
    const project = { projectName: created.projectName, homeDir };
    const scenes = (await projectData.readScreenplayStructure(project)).screenplay.scenes;
    const sceneIds = scenes.map((scene) => scene.id);
    expect(scenes.map((scene) => scene.productionNumber)).toEqual(['1', '2', '3']);

    const context = await projectData.readScreenplayAnalysisContext({ ...project, scenes: '2-3' });
    expect(context.screenplay.scenes.map((scene) => scene.id)).toEqual(sceneIds.slice(1));
    expect((await projectData.readScreenplayAnalysisContext({ ...project, scenes: '1' })).screenplay.scenes.map((scene) => scene.id))
      .toEqual(sceneIds.slice(0, 1));

    await openCurrentProject(project);
    const analysis = validAnalysis(sceneIds, await addMaker(projectData, homeDir));
    const validation = await projectData.validateScreenplayAnalysis({ ...project, analysis });
    expect(Object.keys(validation).sort()).toEqual(['project', 'resourceKeys', 'valid', 'warnings']);
    expect(validation).toMatchObject({ valid: true, warnings: [] });

    await projectData.writeScreenplayAnalysis({ ...project, analysis, idGenerator: createDeterministicIdGenerator() });
    const part = await projectData.readScreenplayAnalysis({ ...project, active: true, scenes: '2' });
    expect(part.analysis?.sceneAnalyses.map((sceneAnalysis) => sceneAnalysis.sceneId)).toEqual([sceneIds[1]]);
    expect(part.analysis?.actSegments).toEqual([expect.objectContaining({ role: 'actTwo', sceneIds: [sceneIds[1]] })]);
    expect(part.analysis?.sceneGroups).toEqual([expect.objectContaining({ title: 'Group 2', sceneIds: [sceneIds[1]] })]);
    expect(part.analysis?.keyBeats).toHaveLength(9);
    expect(part.analysis?.audienceQuestions).toEqual(analysis.audienceQuestions);
    expect(part.analysis?.storyLine).toEqual(analysis.storyLine);
    expect((await projectData.readScreenplayAnalysis({ ...project, active: true })).analysis).toEqual(analysis);

    for (const scenesRange of ['3-1', '4', '1-', '1-2-3']) {
      await expect(projectData.readScreenplayAnalysisContext({ ...project, scenes: scenesRange }))
        .rejects.toMatchObject({ code: 'SCREENPLAY_SCENE_RANGE_INVALID', issues: [expect.objectContaining({ location: { path: ['scenes'] } })] });
    }
  });
});

const CAST = new Set(['cast_maker']);

async function addMaker(projectData: ReturnType<typeof createProjectDataService>, homeDir: string): Promise<string> {
  await projectData.applyCastOperations({
    homeDir,
    document: {
      kind: 'castOperations',
      operations: [{ operation: 'castMember.add', castMember: { key: 'maker', handle: 'maker', name: 'Urban', role: 'protagonist' } }],
    },
    idGenerator: createDeterministicIdGenerator(),
  });
  const maker = (await projectData.listCastMembers({ homeDir })).find((castMember) => castMember.handle === 'maker');
  if (!maker) {
    throw new Error('The test Cast Member was not added.');
  }
  return maker.id;
}

function validAnalysis(sceneIds = ['scene_one', 'scene_two', 'scene_three'], castMemberId = 'cast_maker'): ScreenplayAnalysis {
  const roles = ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution'] as const;
  const levels = ['bad', 'worst', 'good'] as const;
  return {
    structureModel: 'threeAct',
    title: 'Three-act evidence study',
    summary: 'The maker chooses power and faces the human cost of that choice.',
    storyLine: {
      castMemberId,
      centralValue: "The maker's craft serving life",
      levelNames: { good: 'craft that protects', bad: 'craft for hire', worse: 'craft that kills', worst: 'craft that kills his own' },
      startLevel: 'bad',
    },
    actSegments: [
      act('actOne', 'The offer', [sceneIds[0]!]),
      act('actTwo', 'The bargain', [sceneIds[1]!]),
      act('actThree', 'The consequence', [sceneIds[2]!]),
    ],
    keyBeats: roles.map((key, index) => ({
      key,
      label: key,
      sceneId: sceneIds[Math.min(Math.floor(index / 3), 2)],
      synopsis: `Evidence-backed ${key} beat.`,
      critique: critique(sceneIds[Math.min(Math.floor(index / 3), 2)]!),
    })),
    sceneGroups: sceneIds.map((sceneId, index) => ({
      title: `Group ${index + 1}`,
      synopsis: `Scene group ${index + 1} follows one dramatic movement.`,
      sceneIds: [sceneId],
      critique: critique(sceneId),
    })),
    sceneAnalyses: sceneIds.map((sceneId, index) => ({
      sceneId,
      synopsis: `Analysis for ${sceneId}.`,
      turn: { valueAtStake: 'trust', before: 'positive', after: index === 1 ? 'negative' : 'positive', reason: 'The bargain costs the maker his name.' },
      storyLineLevel: levels[index % levels.length]!,
      ...(index === 1 ? { conflict: 'The maker against the Emperor who cannot pay him.' } : {}),
      critique: critique(sceneId),
    })),
    audienceQuestions: [
      { key: 'q1', question: 'Will the maker build the gun?', isMain: true, raisedInSceneId: sceneIds[0]!, answeredInSceneId: sceneIds[2]!, answer: 'He builds it for the other side.' },
      { key: 'q2', question: 'Will anyone forgive him?', isMain: false, raisedInSceneId: sceneIds[1]! },
    ],
    suggestedScenes: [{
      placement: { afterSceneId: sceneIds[0]! },
      title: 'A harder choice',
      purpose: 'Clarify that the maker rejects a viable alternative.',
      synopsis: 'A safe commission is offered and consciously refused.',
      rationale: 'The added decision makes later responsibility legible.',
    }],
  };
}

function act(
  role: 'actOne' | 'actTwo' | 'actThree',
  title: string,
  sceneIds: string[],
) {
  return {
    role,
    title,
    synopsis: `${title} advances the central dramatic question.`,
    sceneIds,
    critique: critique(sceneIds[0]!),
  };
}

function critique(sceneId: string): ScreenplayAnalysisCritique {
  return {
    summary: 'The scene has a clear dramatic turn.',
    strengths: ['The choice is visible in action.'],
    concerns: ['The consequence can arrive sooner.'],
    evidence: [{ sceneId, text: 'A concrete Scene detail supports this reading.' }],
    suggestions: ['Make the next decision more costly.'],
  };
}

function flatScreenplay(): Screenplay {
  return {
    opening: [{ id: 'opening_one', type: 'titleCard', text: 'BASILICA' }],
    scenes: ['one', 'two', 'three'].map((suffix, index) => ({
      id: `scene_${suffix}`,
      productionNumber: String(index + 1),
      heading: `EXT. TEST FIELD ${suffix.toUpperCase()} - DAY`,
      blocks: [{ id: `block_${suffix}`, type: 'action' as const, text: `Action ${suffix}.` }],
    })),
    sections: [],
    structure: ['one', 'two', 'three'].map((suffix, position) => ({
      id: `entry_${suffix}`,
      content: { type: 'scene' as const, sceneId: `scene_${suffix}` },
      position,
    })),
    references: [],
  };
}

function threeActScreenplay(): Screenplay {
  const screenplay = flatScreenplay();
  screenplay.sections = ['one', 'two', 'three'].map((suffix, index) => ({
    id: `act_${suffix}`,
    type: 'act',
    title: `ACT ${['ONE', 'TWO', 'THREE'][index]}`,
  }));
  screenplay.structure = ['one', 'two', 'three'].flatMap((suffix, position) => [
    {
      id: `entry_act_${suffix}`,
      content: { type: 'section' as const, sectionId: `act_${suffix}` },
      position,
    },
    {
      id: `entry_${suffix}`,
      parentSectionId: `act_${suffix}`,
      content: { type: 'scene' as const, sceneId: `scene_${suffix}` },
      position: 0,
    },
  ]);
  return screenplay;
}

function flatScreenplayInput(): ScreenplayInput {
  return {
    opening: [{ key: 'opening-one', type: 'titleCard', text: 'BASILICA' }],
    scenes: ['one', 'two', 'three'].map((suffix) => ({
      key: `scene-${suffix}`,
      heading: `EXT. TEST FIELD ${suffix.toUpperCase()} - DAY`,
      blocks: [{ key: `block-${suffix}`, type: 'action' as const, text: `Action ${suffix}.` }],
    })),
    sections: [],
    structure: ['one', 'two', 'three'].map((suffix, position) => ({
      key: `entry-${suffix}`,
      content: { type: 'scene' as const, scene: { key: `scene-${suffix}` } },
      position,
    })),
    references: [],
  };
}
