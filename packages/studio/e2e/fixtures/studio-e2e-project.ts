import { readCurrentProject, openCurrentProject, closeCurrentProject } from '@gorenku/studio-core/server/project-selection';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ProjectRelativePath,
  SceneBeatsInput,
} from '@gorenku/studio-core/client';
import {
  createDeterministicIdGenerator,
  createProjectDataService,
  createStudioCoordinationService,
} from '@gorenku/studio-core/server';
import type { StudioE2eRuntime } from './studio-e2e-runtime';
import { assertInsideStudioE2eRoot } from './studio-e2e-runtime';
import { FICTIONAL_PROVIDER_CATALOG } from '../../server/testing/fictional-provider-catalog';

export interface StudioE2eProject {
  projectName: string;
  title: string;
  projectPath: string;
}

export interface StudioE2eMovieProject extends StudioE2eProject {
  sceneId: string;
  castMemberId: string;
  locationId: string;
  dialogueId: string;
  sceneBeatsRevisionId: string;
  firstBeatId: string;
  secondBeatId: string;
  shotPlanId: string;
  firstShotId: string;
  secondShotId: string;
  lookbookId: string;
  profileAssetFileId: string;
  characterSheetRoundId: string;
  locationSheetAssetFileId: string;
  lookbookSheetId: string;
  firstShotImageAssetFileId: string;
  secondShotImageAssetFileId: string;
  secondShotImageAlternateAssetFileId: string;
}

export const studioE2eStructuredShotDescription =
  '## Intent\n\nHold @urban against the scale of @city-gate.\n\n' +
  '## Camera & Optics\n\nUse a **Wide Shot** on a **24mm lens** with ' +
  '**Deep Focus** so the gate and cannon remain legible.\n\n' +
  '## End Condition\n\nEnd when @urban looks toward the crew.';

export async function createMinimalMovieProject(input: {
  runtime: StudioE2eRuntime;
  projectName: string;
  title: string;
}): Promise<StudioE2eProject> {
  const projectData = createProjectDataService();
  const created = await projectData.createMovieProject({
    projectName: input.projectName,
    title: input.title,
    logline: 'A deterministic browser E2E project.',
    aspectRatio: '16:9',
    homeDir: input.runtime.isolatedHomeDirectory,
    idGenerator: createDeterministicIdGenerator(),
  });
  await openCurrentProject({
    projectName: input.projectName,
    homeDir: input.runtime.isolatedHomeDirectory,
  });

  return {
    projectName: input.projectName,
    title: input.title,
    projectPath: created.projectPath,
  };
}

export async function createSceneBeatsMovieProject(input: {
  runtime: StudioE2eRuntime;
  projectName: string;
  title: string;
}): Promise<StudioE2eMovieProject> {
  const projectData = createProjectDataService();
  const project = await createMinimalMovieProject(input);

  await projectData.applyCastOperations({
    homeDir: input.runtime.isolatedHomeDirectory,
    document: {
      kind: 'castOperations',
      operations: [
        {
          operation: 'castMember.add',
          castMember: {
            key: 'urban',
            handle: 'urban',
            name: 'Urban',
            role: 'cannon founder',
            description: { overview: 'An engineer caught between craft and power.' },
          },
        },
      ],
    },
    idGenerator: createDeterministicIdGenerator(),
  });
  await projectData.applyLocationOperations({
    homeDir: input.runtime.isolatedHomeDirectory,
    document: {
      kind: 'locationOperations',
      operations: [
        {
          operation: 'location.add',
          location: {
            key: 'city-gate',
            handle: 'city-gate',
            name: 'City Gate',
            description: { overview: 'A battered gate at the defensive wall.' },
          },
        },
      ],
    },
    idGenerator: createDeterministicIdGenerator(),
  });
  await projectData.createScreenplay({
    projectName: input.projectName,
    homeDir: input.runtime.isolatedHomeDirectory,
    screenplay: sampleScreenplayInput(),
    idGenerator: createDeterministicIdGenerator(),
  });

  const ids = await readSampleIds({
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    projectData,
  });
  const sceneBeats = await projectData.createSceneBeatsRevision({
    homeDir: input.runtime.isolatedHomeDirectory,
    document: sampleSceneBeats(ids),
    idGenerator: createDeterministicIdGenerator(),
  });
  const sceneBeatsRevision = await projectData.readSceneBeatsRevision({
    homeDir: input.runtime.isolatedHomeDirectory,
    revisionId: sceneBeats.revision.id,
  });
  const firstBeatId = sceneBeatsRevision.sceneBeats!.beats[0]!.id;
  const secondBeatId = sceneBeatsRevision.sceneBeats!.beats[1]!.id;
  const shotPlan = await projectData.createShotPlan({
    type: 'shot-list',
    projectName: input.projectName,
    homeDir: input.runtime.isolatedHomeDirectory,
    sceneId: ids.sceneId,
    title: 'Gate pressure coverage',
    coverage: {
      sceneBeatsRevisionId: sceneBeats.revision.id,
      beatIds: [firstBeatId, secondBeatId],
    },
    shots: [
      {
        title: 'Urban holds beside the cannon',
        description: studioE2eStructuredShotDescription,
        brief: {
          durationSeconds: 2,
          framing: { start: 'wide-shot' },
          optics: {
            intent: 'Keep @urban and @city-gate legible together.',
            focalLengthMm: 24,
            depthOfField: 'deep',
            focusTarget: '@urban',
          },
          lighting: {
            intent: 'Cold dawn separates @urban from @city-gate.',
          },
        },
      },
      {
        title: 'The crew absorbs the result',
        description: 'Move closer as the crew watches the gate.',
        brief: {
          durationSeconds: 3.5,
          camera: { angle: 'eye-level' },
        },
      },
    ],
  });

  const mediaIds = await seedProjectMedia({
    runtime: input.runtime,
    projectData,
    projectName: input.projectName,
    ids,
    shotPlanId: shotPlan.shotPlan.id,
    firstShotId: shotPlan.shotPlan.shots[0]!.id,
    secondShotId: shotPlan.shotPlan.shots[1]!.id,
  });

  return {
    ...project,
    ...ids,
    sceneBeatsRevisionId: sceneBeats.revision.id,
    firstBeatId,
    secondBeatId,
    shotPlanId: shotPlan.shotPlan.id,
    firstShotId: shotPlan.shotPlan.shots[0]!.id,
    secondShotId: shotPlan.shotPlan.shots[1]!.id,
    ...mediaIds,
  };
}

export async function writeStudioE2eImageSource(input: {
  runtime: StudioE2eRuntime;
  project: StudioE2eMovieProject;
  relativePath: string;
  contents?: Uint8Array;
}): Promise<void> {
  const absolutePath = path.resolve(input.project.projectPath, input.relativePath);
  const relative = path.relative(input.project.projectPath, absolutePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`E2E image source must be inside the project: ${input.relativePath}`);
  }
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, input.contents ?? samplePng());
}

export async function cleanStudioE2eProject(input: {
  runtime: StudioE2eRuntime;
  project: StudioE2eProject;
}): Promise<void> {
  assertInsideStudioE2eRoot(input.runtime, input.project.projectPath);
  await createStudioCoordinationService({
    homeDir: input.runtime.isolatedHomeDirectory,
  }).appendStudioEvent({
    type: 'studio.browserSessionActive',
    browserSessionId: 'studio_e2e_cleanup',
    activityKind: 'focused',
    focus: { screen: 'projectLibrary' },
    source: { kind: 'studio', browserSessionId: 'studio_e2e_cleanup' },
  });
  const current = await readCurrentProject({ homeDir: input.runtime.isolatedHomeDirectory });
  if (current?.projectName === input.project.projectName) {
    await closeCurrentProject({ homeDir: input.runtime.isolatedHomeDirectory });
  }
  await fs.rm(input.project.projectPath, { recursive: true, force: true });
}

export function createStudioE2eProjectName(input: {
  prefix: string;
  workerIndex: number;
  testIndex: number;
  title: string;
}): string {
  const suffix = slugify(slugify(input.title).slice(0, 36)) || 'test';
  return slugify(
    `${input.prefix}-${input.workerIndex}-${input.testIndex}-${Date.now().toString(36)}-${suffix}`
  );
}

export function projectRoute(project: Pick<StudioE2eProject, 'projectName'>): string {
  return `/projects/${encodeURIComponent(project.projectName)}`;
}

export function assertProjectIsInsideStorageRoot(input: {
  runtime: StudioE2eRuntime;
  project: StudioE2eProject;
}): void {
  const relative = path.relative(
    input.runtime.projectStorageRoot,
    input.project.projectPath
  );
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative === '') {
    throw new Error(
      `Project path is not inside Studio E2E storage root: ${input.project.projectPath}`
    );
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

type ProjectDataService = ReturnType<typeof createProjectDataService>;

interface SampleIds {
  sceneId: string;
  castMemberId: string;
  locationId: string;
  dialogueId: string;
  screenplayBlockIds: string[];
}

async function readSampleIds(input: {
  homeDir: string;
  projectName: string;
  projectData: ProjectDataService;
}): Promise<SampleIds> {
  const screenplay = await input.projectData.readScreenplayStructure({
    homeDir: input.homeDir,
    projectName: input.projectName,
  });
  const scene = screenplay.screenplay.scenes[0];
  const castMember = (await input.projectData.listCastMembers({
    homeDir: input.homeDir,
  }))[0];
  const location = (await input.projectData.listLocations({
    homeDir: input.homeDir,
  }))[0];
  const dialogue = scene?.blocks.find((block) => block.type === 'dialogue');
  if (!scene || !dialogue || !castMember || !location) {
    throw new Error('Scene Beats E2E fixture did not create its sample ids.');
  }
  return {
    sceneId: scene.id,
    castMemberId: castMember.id,
    locationId: location.id,
    dialogueId: dialogue.id,
    screenplayBlockIds: scene.blocks.map((block) => block.id),
  };
}

function sampleScreenplayInput(): Parameters<
  ProjectDataService['createScreenplay']
>[0]['screenplay'] {
  return {
    opening: [],
    scenes: [
      {
        key: 'siege-camp',
        heading: 'EXT. CITY GATE - DAY',
        title: 'Ceremony Becomes Physics',
        blocks: [
          {
            key: 'urban-action',
            type: 'action',
            text: 'Urban stands near the cannon as the order is given.',
          },
          {
            key: 'dialogue-order',
            type: 'dialogue',
            characterName: 'URBAN',
            extensions: [],
            parts: [
              {
                key: 'dialogue-order-speech',
                type: 'speech',
                text: 'Hold the gate.',
              },
            ],
          },
        ],
      },
    ],
    sections: [
      { key: 'act-one', type: 'act', title: 'Act I' },
      {
        key: 'bombardment',
        type: 'sequence',
        title: 'The Bombardment',
        description: 'The siege engines become a political instrument.',
      },
    ],
    structure: [
      {
        key: 'act-one-entry',
        content: { type: 'section', section: { key: 'act-one' } },
        position: 0,
      },
      {
        key: 'bombardment-entry',
        parentSection: { key: 'act-one' },
        content: { type: 'section', section: { key: 'bombardment' } },
        position: 0,
      },
      {
        key: 'siege-camp-entry',
        parentSection: { key: 'bombardment' },
        content: { type: 'scene', scene: { key: 'siege-camp' } },
        position: 0,
      },
    ],
    references: [
      {
        key: 'city-gate-setting',
        subject: { type: 'location', id: 'location_test0001' },
        target: { type: 'scene', scene: { key: 'siege-camp' } },
        role: 'setting',
      },
      {
        key: 'urban-presence',
        subject: { type: 'castMember', id: 'cast_test0001' },
        target: {
          type: 'block',
          scene: { key: 'siege-camp' },
          block: { key: 'urban-action' },
        },
        role: 'presence',
      },
      {
        key: 'urban-speaker',
        subject: { type: 'castMember', id: 'cast_test0001' },
        target: {
          type: 'dialogueCue',
          scene: { key: 'siege-camp' },
          turn: { key: 'dialogue-order' },
        },
        role: 'speaker',
      },
    ],
  };
}

function sampleSceneBeats(ids: SampleIds): SceneBeatsInput {
  return {
    sceneId: ids.sceneId,
    beats: [
      {
        title: 'Gate pressure',
        narrativeDevelopment: 'The gate becomes the scene center.',
        narrativePurpose: 'Establish the force pressing against the city.',
        description: 'Dust drifts across the battered gate while Urban stands beside the cannon.',
        castMemberIds: [ids.castMemberId],
        locationIds: [ids.locationId],
        propIds: [],
        screenplayBlockIds: ids.screenplayBlockIds,
      },
      {
        title: 'Crew reaction',
        narrativeDevelopment: 'The cannon crew absorbs the result.',
        narrativePurpose: 'Show consequence through human response.',
        description: 'The crew watches the gate in silence.',
        castMemberIds: [ids.castMemberId],
        locationIds: [ids.locationId],
        propIds: [],
        screenplayBlockIds: ids.screenplayBlockIds.slice(0, 1),
      },
    ],
  };
}

async function seedProjectMedia(input: {
  runtime: StudioE2eRuntime;
  projectData: ProjectDataService;
  projectName: string;
  ids: SampleIds;
  shotPlanId: string;
  firstShotId: string;
  secondShotId: string;
}): Promise<{
  lookbookId: string;
  profileAssetFileId: string;
  characterSheetRoundId: string;
  locationSheetAssetFileId: string;
  lookbookSheetId: string;
  firstShotImageAssetFileId: string;
  secondShotImageAssetFileId: string;
  secondShotImageAlternateAssetFileId: string;
}> {
  const idGenerator = createDeterministicIdGenerator();
  const [wideShotImage, closeUpImage, reactionImage] = await Promise.all([
    fs.readFile(new URL(
      '../../src/features/movie-studio/shot-design/generated/images/shot-size-wide-shot.webp',
      import.meta.url,
    )),
    fs.readFile(new URL(
      '../../src/features/movie-studio/shot-design/generated/images/shot-size-close-up.webp',
      import.meta.url,
    )),
    fs.readFile(new URL(
      '../../src/features/movie-studio/shot-design/generated/images/subject-reaction.webp',
      import.meta.url,
    )),
  ]);
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/urban-profile.png',
    contents: samplePng(),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/urban-character-sheet.png',
    contents: samplePng(),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/gate-location-sheet.png',
    contents: samplePng(),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/gate-location-hero.png',
    contents: samplePng(),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/lookbook-sheet.png',
    contents: samplePng(),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/audio/urban-sample.mp3',
    contents: Buffer.from('urban voice sample'),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/audio/urban-dialogue-take.mp3',
    contents: Buffer.from('urban dialogue take'),
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/shot-one-wide.webp',
    contents: wideShotImage,
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/shot-two-close-up.webp',
    contents: closeUpImage,
  });
  await writeProjectFile({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectRelativePath: 'generated/media/shot-two-reaction.webp',
    contents: reactionImage,
  });

  const profile = await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'cast.profile',
    target: { kind: 'castMember', id: input.ids.castMemberId },
    sourceProjectRelativePath: 'generated/media/urban-profile.png',
    title: 'Urban profile',
    select: true,
  });
  await input.projectData.updateAssetFile({
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    assetFileId: profile.assetFile.id,
    title: 'Urban profile',
    oneLineSummary: 'Browser E2E selectable profile image.',
    referenceName: 'urban-profile',
    tags: ['browser-e2e'],
  });
  const characterSheetRoundId = await createStudioE2eCharacterSheetRound({
    projectData: input.projectData,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    castMemberId: input.ids.castMemberId,
    candidateProjectRelativePath: 'generated/media/urban-profile.png',
  });
  const characterSheet = await input.projectData.attachGenerationMedia({
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      homeDir: input.runtime.isolatedHomeDirectory,
      projectName: input.projectName,
      purpose: 'cast.character-sheet',
      target: { kind: 'castingRound', id: characterSheetRoundId },
      castingModelKey: STUDIO_E2E_CASTING_MODEL_KEY,
      sourceProjectRelativePath: 'generated/media/urban-character-sheet.png',
      title: 'Urban character sheet',
  });
  await input.projectData.updateAssetFile({
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    assetFileId: characterSheet.assetFile.id,
    title: 'Urban character sheet',
    oneLineSummary: 'Browser E2E character sheet reference.',
    referenceName: 'urban-character-sheet',
    tags: ['browser-e2e'],
  });
  const locationSheet =
    await input.projectData.attachGenerationMedia({
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      homeDir: input.runtime.isolatedHomeDirectory,
      projectName: input.projectName,
      purpose: 'location.sheet',
      target: { kind: 'location', id: input.ids.locationId },
      sourceProjectRelativePath: 'generated/media/gate-location-sheet.png',
      title: 'Gate Location Sheet',
    });
  await input.projectData.updateAssetFile({
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    assetFileId: locationSheet.assetFile.id,
    title: 'Gate Location Sheet',
    oneLineSummary: 'The gate, approach, and defensive masonry.',
    referenceName: 'gate-location-sheet',
    tags: ['browser-e2e'],
  });
  await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'location.hero',
    target: { kind: 'location', id: input.ids.locationId },
    sourceProjectRelativePath: 'generated/media/gate-location-hero.png',
    title: 'City Gate hero',
    select: true,
  });
  const lookbook = await input.projectData.writeProductionLookbook({
    projectName: input.projectName,
    homeDir: input.runtime.isolatedHomeDirectory,
    document: lookbookDocument(),
    idGenerator,
  });
  const lookbookSheet = await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'lookbook.video-sheet',
    target: { kind: 'lookbook', id: lookbook.lookbook.id },
    sourceProjectRelativePath: 'generated/media/lookbook-sheet.png',
    title: 'Imperial Wound Sheet',
  });
  await input.projectData.attachCastVoice({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    document: {
      kind: 'castVoiceFileAttachment',
      castMemberId: input.ids.castMemberId,
      name: 'urban-primary',
      voiceIdentity: {
        provider: 'acme',
        voiceId: 'voice_urban_primary',
      },
      purpose: 'Primary speaking voice for dialogue audio browser tests.',
      sample: {
        sourceProjectRelativePath:
          'generated/audio/urban-sample.mp3' as ProjectRelativePath,
        title: 'Urban primary voice sample',
      },
    },
  });
  await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'shot-plan.dialogue-audio',
    target: { kind: 'shotPlan', id: input.shotPlanId },
    turnRange: { start: 1, end: 1 },
    sourceProjectRelativePath: 'generated/audio/urban-dialogue-take.mp3',
    title: 'Urban dialogue take',
    generationProvenance: {
      provider: 'acme',
      model: 'voice-basic',
      mediaKind: 'audio',
      prompt: 'Hold the gate.',
      request: {
        text: 'Hold the gate.',
        voice_id: 'voice_urban_primary',
      },
      receipt: { request_id: 'e2e_urban_dialogue_take' },
    },
  });
  const firstShotImage = await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'shot.image',
    target: { kind: 'shot', id: input.firstShotId },
    sourceProjectRelativePath: 'generated/media/shot-one-wide.webp',
    title: 'Urban and the cannon',
    select: true,
  });
  const secondShotImage = await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    homeDir: input.runtime.isolatedHomeDirectory,
    projectName: input.projectName,
    purpose: 'shot.image',
    target: { kind: 'shot', id: input.secondShotId },
    sourceProjectRelativePath: 'generated/media/shot-two-close-up.webp',
    title: 'Crew close-up',
    select: true,
  });
  const secondShotImageAlternate =
    await input.projectData.attachGenerationMedia({
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      homeDir: input.runtime.isolatedHomeDirectory,
      projectName: input.projectName,
      purpose: 'shot.image',
      target: { kind: 'shot', id: input.secondShotId },
      sourceProjectRelativePath: 'generated/media/shot-two-reaction.webp',
      title: 'Crew reaction',
    });

  return {
    lookbookId: lookbook.lookbook.id,
    profileAssetFileId: profile.assetFile.id,
    characterSheetRoundId,
    locationSheetAssetFileId: locationSheet.assetFile.id,
    lookbookSheetId: lookbookSheet.ownerRecord!.id,
    firstShotImageAssetFileId: firstShotImage.assetFile.id,
    secondShotImageAssetFileId: secondShotImage.assetFile.id,
    secondShotImageAlternateAssetFileId: secondShotImageAlternate.assetFile.id,
  };
}

/** The casting route model key the e2e casting rounds name; a fictional route. */
export const STUDIO_E2E_CASTING_MODEL_KEY = 'acme-sheet';

/**
 * A character sheet is imported into a costume's casting round, and a
 * costume's Look must be cast first: writes one Look, casts it with a
 * candidate made from `candidateProjectRelativePath`, writes one costume and
 * returns that costume's character sheet round id.
 */
async function createStudioE2eCharacterSheetRound(input: {
  projectData: ProjectDataService;
  homeDir: string;
  projectName: string;
  castMemberId: string;
  candidateProjectRelativePath: string;
}): Promise<string> {
  const project = { homeDir: input.homeDir, projectName: input.projectName };
  const createRound = async (subject: { kind: 'castLook' | 'castCostume'; id: string }) =>
    (await input.projectData.createCastingRound({
      ...project,
      document: {
        kind: 'castingRoundCreate',
        subject,
        routes: [{ provider: 'acme', model: { key: STUDIO_E2E_CASTING_MODEL_KEY, name: 'Acme Sheet' }, count: 1 }],
        maxConcurrentGenerations: 1,
        referenceAssetFileIds: [],
        estimatedCost: { amount: 0, currency: 'USD' },
      },
    })).round.id;
  const look = (await input.projectData.writeCastLooksPlan({
    ...project,
    document: { kind: 'castLooksPlan', castMemberId: input.castMemberId, looks: [{ name: 'Main', sceneIds: [] }] },
  })).looks[0]!;
  const candidate = await input.projectData.attachGenerationMedia({
    providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    ...project,
    purpose: 'cast.casting-candidate',
    target: { kind: 'castingRound', id: await createRound({ kind: 'castLook', id: look.id }) },
    sourceProjectRelativePath: input.candidateProjectRelativePath,
    castingModelKey: STUDIO_E2E_CASTING_MODEL_KEY,
  });
  await input.projectData.selectAssetFile({
    ...project,
    target: { kind: 'castLook', id: look.id },
    assetFileId: candidate.assetFile.id,
  });
  const costume = (await input.projectData.writeCastWardrobePlan({
    ...project,
    document: {
      kind: 'castWardrobePlan',
      castMemberId: input.castMemberId,
      costumes: [{ name: 'Foundry', lookId: look.id, wardrobe: ['Leather apron'], continuityNotes: [], sceneIds: [] }],
    },
  })).costumes[0]!;
  return await createRound({ kind: 'castCostume', id: costume.id });
}

async function writeProjectFile(input: {
  projectData: ProjectDataService;
  homeDir: string;
  projectRelativePath: string;
  contents: string | Uint8Array;
}): Promise<void> {
  const project = await readCurrentProject({
    homeDir: input.homeDir,
  });
  if (!project) {
    throw new Error('Expected current project to exist.');
  }
  const absolutePath = path.join(project.projectFolder, input.projectRelativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, input.contents);
}

export function samplePng(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
    'base64'
  );
}

function lookbookDocument() {
  return {
    kind: 'productionLookbook' as const,
    productionLookbook: {
      name: 'Imperial Wound',
      thesis: {
        statement: 'The movie should feel rigorous and tense.',
        principles: ['Use negative space as pressure.'],
      },
      palette: {
        description: 'Stone, smoke, and muted gold.',
        colors: [
          {
            hex: '#8a6f2a',
            name: 'Wounded gold',
            meaning: 'Ceremony under pressure.',
          },
        ],
        observations: [
          { text: 'Warmth appears only where authority is strained.' },
        ],
      },
      toneMood: {
        tone: 'controlled dread',
        moodTags: ['tense'],
        description: 'The image language stays austere and watchful.',
      },
      composition: {
        description: 'Orderly compositions tighten around decisions.',
        patterns: [
          {
            name: 'Map pressure',
            description: 'Maps and walls compress the frame.',
          },
        ],
      },
      lighting: {
        description: 'Practical pools of warm light cut through cool rooms.',
        patterns: [
          {
            name: 'Lamp islands',
            description: 'Oil lamps isolate decision makers.',
          },
        ],
      },
      texture: {
        description: 'Stone, vellum, smoke, and worn metal carry texture.',
        observations: [{ text: 'Fine surface texture is visible in midtones.' }],
      },
      camera: {
        description: 'Camera grammar is patient and observant.',
        movement: [
          {
            name: 'Slow push',
            description: 'Push in only when a decision hardens.',
          },
        ],
        motion: [
          {
            name: 'Held labor',
            description: 'Blocking moves with deliberate weight.',
          },
        ],
        framing: [
          {
            name: 'Measured distance',
            description: 'Close-ups are rare and earned.',
          },
        ],
      },
    },
    sourceInspirationFolderIds: [],
  };
}
