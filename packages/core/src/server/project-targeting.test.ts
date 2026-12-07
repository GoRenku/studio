import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CharacterArc } from '../client/character-arcs/model.js';
import type {
  CastDesignDocument,
  LocationDesignDocument,
  PropDesignDocument,
} from '../client/department-design.js';
import type { ScreenplayInput } from '../client/screenplay/index.js';
import type { ScreenplayAnalysis } from '../client/screenplay-analysis/index.js';
import { createDeterministicIdGenerator, createProjectDataService } from './index.js';
import { openCurrentProject, readCurrentProject } from './project-selection/index.js';
import {
  createBlankMovieProject,
  createSampleMovieProject,
  writeConfig,
} from './testing/project-data-fixtures.js';

const TARGET = 'constantinople';
const CURRENT = 'blank-movie';

describe('commands act on the named Project while another is current', () => {
  let homeDir: string;
  let projectData = createProjectDataService();

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-project-targeting-test-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    projectData = createProjectDataService();
    await createSampleMovieProject({ homeDir, projectData });
    await createBlankMovieProject({ homeDir, projectData });
    await openCurrentProject({ projectName: CURRENT, homeDir });
  });

  async function expectCurrentProjectUnchanged(): Promise<void> {
    await expect(readCurrentProject({ homeDir })).resolves.toMatchObject({ projectName: CURRENT });
  }

  it('A8: cast facts and Cast Designs write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const applied = await projectData.applyCastOperations({
      ...target,
      document: {
        kind: 'castOperations',
        operations: [{ operation: 'castMember.add', castMember: { key: 'envoy', handle: 'envoy', name: 'Envoy' } }],
      },
    });
    expect(applied.project).toMatchObject({ projectName: TARGET });
    const castMemberId = applied.generatedIds!.find((entry) => entry.key === 'envoy')!.id;

    const written = await projectData.writeCastDesign({ ...target, document: castDesign(castMemberId) });
    expect(written.project).toMatchObject({ projectName: TARGET });
    await expect(projectData.readCastDesign({ ...target, castMemberId, active: true }))
      .resolves.toMatchObject({ design: { title: 'Envoy Casting Direction' } });
    await expect(projectData.readCastContext({ ...target, castMemberId }))
      .resolves.toMatchObject({ project: { projectName: TARGET } });

    expect((await projectData.listCastMembers(target)).map((member) => member.handle)).toContain('envoy');
    expect(await projectData.listCastMembers({ homeDir })).toEqual([]);
    await expectCurrentProjectUnchanged();
  });

  it('A8: location facts and Location Designs write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const applied = await projectData.applyLocationOperations({
      ...target,
      document: {
        kind: 'locationOperations',
        operations: [{ operation: 'location.add', location: { key: 'harbor', handle: 'harbor', name: 'Harbor' } }],
      },
    });
    expect(applied.project).toMatchObject({ projectName: TARGET });
    const locationId = applied.generatedIds!.find((entry) => entry.key === 'harbor')!.id;

    const written = await projectData.writeLocationDesign({ ...target, document: locationDesign(locationId) });
    expect(written.project).toMatchObject({ projectName: TARGET });
    await expect(projectData.readLocationContext({ ...target, locationId }))
      .resolves.toMatchObject({ project: { projectName: TARGET }, activeDesign: { title: 'Harbor Production Design' } });

    expect((await projectData.listLocations(target)).map((location) => location.handle)).toContain('harbor');
    expect(await projectData.listLocations({ homeDir })).toEqual([]);
    await expectCurrentProjectUnchanged();
  });

  it('A8: prop facts and Prop Designs write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const applied = await projectData.applyPropOperations({
      ...target,
      document: {
        kind: 'propOperations',
        operations: [{ operation: 'prop.add', prop: { key: 'lantern', handle: 'lantern', name: 'Lantern' } }],
      },
    });
    expect(applied.project).toMatchObject({ projectName: TARGET });
    const propId = applied.generatedIds!.find((entry) => entry.key === 'lantern')!.id;

    const written = await projectData.writePropDesign({ ...target, document: propDesign(propId) });
    expect(written.project).toMatchObject({ projectName: TARGET });
    await expect(projectData.readPropContext({ ...target, propId }))
      .resolves.toMatchObject({ project: { projectName: TARGET }, activeDesign: { title: 'Lantern Prop Design' } });

    expect((await projectData.listProps(target)).map((prop) => prop.handle)).toEqual(['lantern']);
    expect(await projectData.listProps({ homeDir })).toEqual([]);
    await expectCurrentProjectUnchanged();
  });

  it('character arcs write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const sceneId = (await projectData.readScreenplayStructure(target)).screenplay.scenes[0]!.id;
    const narrator = (await projectData.listCastMembers(target)).find((member) => member.handle === 'narrator')!;

    const written = await projectData.writeCharacterArcs({
      ...target,
      document: { kind: 'characterArcs', arcs: [{ castMemberId: narrator.id, arc: flatArc(sceneId) }] },
    });
    expect(written).toMatchObject({ project: { projectName: TARGET }, written: [narrator.id] });
    await expect(projectData.readCharacterArc({ ...target, castMemberId: narrator.id }))
      .resolves.toMatchObject({ arc: { arcType: 'flat' } });

    await expect(projectData.listCharacterArcs({ homeDir })).resolves.toMatchObject({
      project: { projectName: CURRENT },
      arcs: [],
    });
    await expectCurrentProjectUnchanged();
  });

  it('Scene Beats write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const scene = (await projectData.readScreenplayStructure(target)).screenplay.scenes[0]!;
    const beat = {
      title: 'The map',
      description: 'Mehmed studies the city map.',
      narrativeDevelopment: 'The siege becomes a plan.',
      narrativePurpose: 'Establish the goal.',
      castMemberIds: [],
      locationIds: [],
      propIds: [],
      screenplayBlockIds: [scene.blocks[0]!.id],
    };

    const created = await projectData.createSceneBeatsRevision({
      ...target,
      document: { sceneId: scene.id, beats: [beat] },
    });
    expect(created.project).toMatchObject({ projectName: TARGET });

    const applied = await projectData.applySceneBeatsOperations({
      ...target,
      document: {
        sceneId: scene.id,
        baseRevisionId: created.activeRevisionId,
        activate: true,
        operations: [{ operation: 'beats.insert', placement: { position: 'end' }, beats: [{ ...beat, title: 'The walls' }] }],
      },
    });
    expect(applied.project).toMatchObject({ projectName: TARGET });
    await expect(projectData.readSceneBeatsContext({ ...target, sceneId: scene.id })).resolves.toMatchObject({
      project: { projectName: TARGET },
      activeRevision: { id: applied.createdRevisionId },
    });
    await expect(projectData.listSceneBeatsRevisions({ ...target, sceneId: scene.id }))
      .resolves.toMatchObject({ revisions: [expect.anything(), expect.anything()] });
    await expectCurrentProjectUnchanged();
  });

  it('Screenplay Analyses write to the named Project', async () => {
    await projectData.createMovieProject({
      projectName: 'three-scenes',
      title: 'Three Scenes',
      homeDir,
      idGenerator: createDeterministicIdGenerator(),
    });
    await projectData.createScreenplay({
      projectName: 'three-scenes',
      homeDir,
      screenplay: threeSceneScreenplay(),
      idGenerator: createDeterministicIdGenerator(),
    });
    await openCurrentProject({ projectName: CURRENT, homeDir });
    const target = { homeDir, projectName: 'three-scenes' };
    const sceneIds = (await projectData.readScreenplayStructure(target)).screenplay.scenes.map((scene) => scene.id);

    await expect(projectData.readScreenplayAnalysisContext(target)).resolves.toMatchObject({
      project: { projectName: 'three-scenes' },
      analysisMethod: { supported: true },
    });
    const castApplied = await projectData.applyCastOperations({
      ...target,
      document: {
        kind: 'castOperations',
        operations: [{ operation: 'castMember.add', castMember: { key: 'walker', handle: 'walker', name: 'Walker' } }],
      },
    });
    const walkerId = castApplied.generatedIds!.find((entry) => entry.key === 'walker')!.id;
    const written = await projectData.writeScreenplayAnalysis({
      ...target,
      analysis: threeActAnalysis(sceneIds, walkerId),
    });
    expect(written.project).toMatchObject({ projectName: 'three-scenes' });
    await expect(projectData.listScreenplayAnalyses(target))
      .resolves.toMatchObject({ activeAnalysisId: written.activeAnalysisId });

    await expect(projectData.listScreenplayAnalyses({ homeDir })).resolves.toMatchObject({
      project: { projectName: CURRENT },
      analyses: [],
    });
    await expectCurrentProjectUnchanged();
  });

  it('Inspiration and Lookbook commands write to the named Project', async () => {
    const target = { homeDir, projectName: TARGET };
    const created = await projectData.createInspirationFolder({ ...target, name: 'Harbor light' });
    expect(created.project).toMatchObject({ projectName: TARGET });

    expect((await projectData.listInspirationFolders(target)).items.map((folder) => folder.name))
      .toEqual(['Harbor light']);
    expect((await projectData.listInspirationFolders({ homeDir })).items).toEqual([]);
    await expect(projectData.readProjectLookbooks(target))
      .resolves.toMatchObject({ project: { projectName: TARGET } });
    await expectCurrentProjectUnchanged();
  });

  it('director context reads the named Project', async () => {
    await expect(projectData.readDirectorContext({ homeDir, projectName: TARGET }))
      .resolves.toMatchObject({ project: { name: TARGET }, screenplay: { exists: true } });
    await expect(projectData.readDirectorContext({ homeDir }))
      .resolves.toMatchObject({ project: { name: CURRENT }, screenplay: { exists: false } });
  });

  it('fails with a structured error for a Project that does not exist', async () => {
    await expect(projectData.listCastMembers({ homeDir, projectName: 'missing-project' }))
      .rejects.toMatchObject({ code: 'PROJECT_DATA020' });
    await expectCurrentProjectUnchanged();
  });
});

function castDesign(castMemberId: string): CastDesignDocument {
  return {
    kind: 'castDesign',
    castMemberId,
    title: 'Envoy Casting Direction',
    design: {
      interpretation: { roleUnderstanding: 'A careful messenger.', audienceRead: ['wary'], contradictions: ['Polite but pressing'] },
      appearance: { ageRead: 'forties', posture: 'upright', movement: 'measured' },
      performance: {
        behavioralPressure: ['Weighs each word'],
        stillness: ['Waits for answers'],
        gesture: ['Open palms'],
        statusShifts: ['Guest becomes witness'],
        sceneEnergy: ['Tense'],
      },
      costume: { baseWardrobeLogic: ['Travel-worn formal layers'] },
      voiceCasting: { voiceIdentity: 'Low, deliberate voice' },
      continuity: { mustRemainConsistent: ['Measured movement'], canChange: ['Fatigue'] },
      generationGuidance: {
        characterSheetPositive: ['envoy portrait'],
        characterSheetNegative: ['modern clothing'],
        profilePositive: ['three-quarter portrait'],
        profileNegative: ['glamour lighting'],
      },
    },
  };
}

function locationDesign(locationId: string): LocationDesignDocument {
  return {
    kind: 'locationDesign',
    locationId,
    title: 'Harbor Production Design',
    design: {
      spatialThesis: 'A working harbor under siege pressure.',
      architecture: ['Stone quay'],
      setDressing: ['Coiled ropes'],
      materialsAndSurfaces: ['Wet stone'],
      atmosphere: ['Sea mist'],
      recurringObjects: [{ name: 'chain boom', description: 'Iron chain across the harbor mouth.' }],
      continuity: ['Chain stays visible'],
      locationSheetGuidance: ['Show the quay and harbor mouth'],
      generationGuidance: ['Medieval harbor'],
    },
  };
}

function propDesign(propId: string): PropDesignDocument {
  return {
    kind: 'propDesign',
    propId,
    title: 'Lantern Prop Design',
    design: {
      designThesis: 'A small light carried through dark scenes.',
      formAndSilhouette: ['Pierced brass cylinder'],
      materialsAndSurfaces: ['Brass'],
      constructionAndFunction: ['Hinged door'],
      scaleAndHandling: ['Carried in one hand'],
      statesAndVariants: ['Lit', 'unlit'],
      continuity: ['Handle on the left'],
      propSheetGuidance: ['Show front and open door'],
      generationGuidance: ['Ottoman brass lantern'],
    },
  };
}

function flatArc(sceneId: string): CharacterArc {
  return {
    kind: 'characterArc',
    arcType: 'flat',
    startState: 'Tells the story as it was.',
    endState: 'Still tells it as it was.',
    ends: { high: 'Certain', low: 'Doubting' },
    spine: {
      want: { text: 'To be heard.', sceneIds: [sceneId] },
      truthHeld: { text: 'Memory outlasts empires.', sceneIds: [sceneId] },
    },
    turningPoints: [
      { sceneIds: [sceneId], label: 'Opens the tale', state: 'Calm.', position: 4 },
      { sceneIds: [sceneId], label: 'Closes the tale', state: 'Calm.', position: 4 },
    ],
  };
}

function threeSceneScreenplay(): ScreenplayInput {
  const suffixes = ['one', 'two', 'three'];
  return {
    opening: [],
    scenes: suffixes.map((suffix) => ({
      key: `scene-${suffix}`,
      heading: `EXT. FIELD ${suffix.toUpperCase()} - DAY`,
      blocks: [{ key: `block-${suffix}`, type: 'action' as const, text: `Action ${suffix}.` }],
    })),
    sections: [],
    structure: suffixes.map((suffix, position) => ({
      key: `entry-${suffix}`,
      content: { type: 'scene' as const, scene: { key: `scene-${suffix}` } },
      position,
    })),
    references: [],
  };
}

function threeActAnalysis(sceneIds: string[], castMemberId: string): ScreenplayAnalysis {
  const critique = (sceneId: string) => ({
    summary: 'A clear turn.',
    strengths: ['Visible choice.'],
    concerns: ['Late consequence.'],
    evidence: [{ sceneId, text: 'A concrete detail.' }],
    suggestions: ['Raise the cost.'],
  });
  const roles = ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution'] as const;
  const acts = ['actOne', 'actTwo', 'actThree'] as const;
  return {
    structureModel: 'threeAct',
    title: 'Targeted analysis',
    summary: 'A short three-act reading.',
    storyLine: {
      castMemberId,
      centralValue: 'Getting home',
      levelNames: { good: 'home', bad: 'lost', worse: 'stranded', worst: 'gone for good' },
      startLevel: 'good',
    },
    actSegments: acts.map((role, index) => ({
      role,
      title: `Act ${index + 1}`,
      synopsis: `Act ${index + 1} moves the story.`,
      sceneIds: [sceneIds[index]!],
      critique: critique(sceneIds[index]!),
    })),
    keyBeats: roles.map((key, index) => ({
      key,
      label: key,
      sceneId: sceneIds[Math.floor(index / 3)],
      synopsis: `The ${key} beat.`,
      critique: critique(sceneIds[Math.floor(index / 3)]!),
    })),
    sceneGroups: sceneIds.map((sceneId, index) => ({
      title: `Group ${index + 1}`,
      synopsis: `Group ${index + 1}.`,
      sceneIds: [sceneId],
      critique: critique(sceneId),
    })),
    sceneAnalyses: sceneIds.map((sceneId) => ({
      sceneId,
      synopsis: `Analysis for ${sceneId}.`,
      turn: { valueAtStake: 'Safety', before: 'positive' as const, after: 'negative' as const, reason: 'The road closes.' },
      storyLineLevel: 'bad' as const,
      critique: critique(sceneId),
    })),
    audienceQuestions: [{
      key: 'home',
      question: 'Will the walker get home?',
      isMain: true,
      raisedInSceneId: sceneIds[0]!,
      answeredInSceneId: sceneIds[2]!,
      answer: 'Yes, by the last field.',
    }],
    suggestedScenes: [],
  };
}
