import type { ProjectRelativePath } from '../../../client/index.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import { listAssetFileRecordsIncludingDiscarded } from '../../database/access/asset-files.js';
import { normalizeProjectRelativePath } from '../../files/project-relative-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { ProjectAssetFileDestination, ProjectMediaKind } from '../types.js';
import type { ProjectAssetFileNamingMode } from '../types.js';
import {
  resolveProjectCoverDestinationFile,
  resolveProjectCoverDestinationOutputNames,
  resolveProjectCoverDestinationRoot,
} from './project-cover.js';
import {
  resolveCastDestinationFile,
  resolveCastDestinationOutputNames,
  resolveCastDestinationRoot,
} from './cast.js';
import {
  resolveLocationDestinationFile,
  resolveLocationDestinationOutputNames,
  resolveLocationDestinationRoot,
} from './location.js';
import {
  resolvePropDestinationFile,
  resolvePropDestinationOutputNames,
  resolvePropDestinationRoot,
} from './prop.js';
import {
  resolveLookbookDestinationFile,
  resolveLookbookDestinationOutputNames,
  resolveLookbookDestinationRoot,
} from './lookbook.js';
import {
  resolveShotPlanDialogueAudioDestinationFile,
  resolveShotPlanDialogueAudioDestinationOutputNames,
  resolveShotPlanDialogueAudioDestinationRoot,
} from './shot-plan-dialogue-audio.js';
import {
  resolveSceneStoryboardDestinationFile,
  resolveSceneStoryboardDestinationOutputNames,
  resolveSceneStoryboardDestinationRoot,
} from './scene-storyboard.js';
import type {
  DestinationKind,
  DestinationResolver,
  DestinationResolverRegistry,
} from './types.js';
import {
  resolveShotDestinationFile,
  resolveShotDestinationOutputNames,
  resolveShotDestinationRoot,
} from './shot.js';
import {
  resolveShotPlanVideoDestinationFile,
  resolveShotPlanVideoDestinationOutputNames,
  resolveShotPlanVideoDestinationRoot,
} from './shot-plan-video.js';
import {
  resolveShotPlanVideoReferenceDestinationFile,
  resolveShotPlanVideoReferenceDestinationOutputNames,
  resolveShotPlanVideoReferenceDestinationRoot,
} from './shot-plan-video-reference.js';
import {
  resolveScreenplayDestinationFile,
  resolveScreenplayDestinationOutputNames,
  resolveScreenplayDestinationRoot,
} from './screenplay.js';
import {
  resolveAssetFileVideoEditDestinationFile,
  resolveAssetFileVideoEditDestinationOutputNames,
  resolveAssetFileVideoEditDestinationRoot,
} from './asset-file-video-edit.js';

import { resolveInspirationDestinationFile, resolveInspirationDestinationRoot, resolveInspirationDestinationOutputNames } from './inspiration.js';
import { resolveResearchDestinationFile, resolveResearchDestinationRoot, resolveResearchDestinationOutputNames } from './research.js';
import {
  resolveAssetFileImageEditDestinationFile,
  resolveAssetFileImageEditDestinationOutputNames,
  resolveAssetFileImageEditDestinationRoot,
} from './asset-file-image-edit.js';

const castCharacterSheetResolver = castResolver<'cast.characterSheet'>();
const castProfileResolver = castResolver<'cast.profile'>();
const castCastingCandidateResolver = castResolver<'cast.castingCandidate'>();
const castVoiceSampleResolver = castResolver<'cast.voiceSample'>();
const locationSheetResolver = locationResolver<'location.sheet'>();
const locationHeroResolver = locationResolver<'location.hero'>();
const locationWorldResolver = locationResolver<'location.world'>();
const propSheetResolver = propResolver<'prop.sheet'>();
const propHeroResolver = propResolver<'prop.hero'>();
const lookbookImageResolver = lookbookResolver<'visualLanguage.lookbookImage'>();
const lookbookSheetResolver = lookbookResolver<'visualLanguage.lookbookSheet'>();

const destinationResolvers = {
  'assetFile.imageEdit': {
    resolveFile: resolveAssetFileImageEditDestinationFile,
    resolveRoot: resolveAssetFileImageEditDestinationRoot,
    resolveOutputNames: resolveAssetFileImageEditDestinationOutputNames,
  },
  'inspiration': {
    resolveFile: resolveInspirationDestinationFile,
    resolveRoot: resolveInspirationDestinationRoot,
    resolveOutputNames: resolveInspirationDestinationOutputNames,
  },
  'research': {
    resolveFile: resolveResearchDestinationFile,
    resolveRoot: resolveResearchDestinationRoot,
    resolveOutputNames: resolveResearchDestinationOutputNames,
  },
  'project.cover': {
    resolveFile: resolveProjectCoverDestinationFile,
    resolveRoot: resolveProjectCoverDestinationRoot,
    resolveOutputNames: resolveProjectCoverDestinationOutputNames,
  },
  'screenplay.source': {
    resolveFile: resolveScreenplayDestinationFile,
    resolveRoot: resolveScreenplayDestinationRoot,
    resolveOutputNames: resolveScreenplayDestinationOutputNames,
  },
  'screenplay.supportingMaterial': {
    resolveFile: resolveScreenplayDestinationFile,
    resolveRoot: resolveScreenplayDestinationRoot,
    resolveOutputNames: resolveScreenplayDestinationOutputNames,
  },
  'assetFile.videoEdit': {
    resolveFile: resolveAssetFileVideoEditDestinationFile,
    resolveRoot: resolveAssetFileVideoEditDestinationRoot,
    resolveOutputNames: resolveAssetFileVideoEditDestinationOutputNames,
  },
  'shotPlan.video': {
    resolveFile: resolveShotPlanVideoDestinationFile,
    resolveRoot: resolveShotPlanVideoDestinationRoot,
    resolveOutputNames: resolveShotPlanVideoDestinationOutputNames,
  },
  'shotPlan.previs': {
    resolveFile: resolveShotPlanVideoDestinationFile,
    resolveRoot: resolveShotPlanVideoDestinationRoot,
    resolveOutputNames: resolveShotPlanVideoDestinationOutputNames,
  },
  'shotPlan.videoReference': {
    resolveFile: resolveShotPlanVideoReferenceDestinationFile,
    resolveRoot: resolveShotPlanVideoReferenceDestinationRoot,
    resolveOutputNames: resolveShotPlanVideoReferenceDestinationOutputNames,
  },
  'cast.characterSheet': castCharacterSheetResolver,
  'cast.profile': castProfileResolver,
  'cast.castingCandidate': castCastingCandidateResolver,
  'cast.voiceSample': castVoiceSampleResolver,
  'location.sheet': locationSheetResolver,
  'location.hero': locationHeroResolver,
  'location.world': locationWorldResolver,
  'prop.sheet': propSheetResolver,
  'prop.hero': propHeroResolver,
  'visualLanguage.lookbookImage': lookbookImageResolver,
  'visualLanguage.lookbookSheet': lookbookSheetResolver,
  'shotPlan.dialogueAudio': {
    resolveFile: resolveShotPlanDialogueAudioDestinationFile,
    resolveRoot: resolveShotPlanDialogueAudioDestinationRoot,
    resolveOutputNames: resolveShotPlanDialogueAudioDestinationOutputNames,
  },
  'scene.storyboardImage': {
    resolveFile: resolveSceneStoryboardDestinationFile,
    resolveRoot: resolveSceneStoryboardDestinationRoot,
    resolveOutputNames: resolveSceneStoryboardDestinationOutputNames,
  },
  'shot.image': {
    resolveFile: resolveShotDestinationFile,
    resolveRoot: resolveShotDestinationRoot,
    resolveOutputNames: resolveShotDestinationOutputNames,
  },
} satisfies DestinationResolverRegistry;

export function resolveDurableDestinationFile(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: ProjectAssetFileDestination;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath: ProjectRelativePath;
  mediaKind: ProjectMediaKind;
  now: string;
}): ProjectRelativePath {
  return resolverFor(input.destination).resolveFile({
    ...input,
    reservedProjectRelativePaths: retainedAssetFilePathReservations(input.session),
  } as never);
}

export function resolveDurableDestinationRoot(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: ProjectAssetFileDestination;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath?: ProjectRelativePath;
  now: string;
}): ProjectRelativePath {
  return resolverFor(input.destination).resolveRoot(input as never);
}

export function resolveDurableDestinationOutputNames(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  destination: ProjectAssetFileDestination;
  namingMode: ProjectAssetFileNamingMode;
  sourceProjectRelativePath: ProjectRelativePath;
  mediaKind: ProjectMediaKind;
  outputCount: number;
  now: string;
  outputFormatHint?: string;
}): string[] {
  return resolverFor(input.destination).resolveOutputNames({
    ...input,
    reservedProjectRelativePaths: retainedAssetFilePathReservations(input.session),
  } as never);
}

function retainedAssetFilePathReservations(
  session: DatabaseSession,
): ReadonlySet<ProjectRelativePath> {
  return new Set(
    listAssetFileRecordsIncludingDiscarded(session).map((file) =>
      normalizeProjectRelativePath(file.projectRelativePath)
    ),
  );
}

function castResolver<K extends 'cast.characterSheet' | 'cast.profile' | 'cast.castingCandidate' | 'cast.voiceSample'>(): DestinationResolver<K> {
  return {
    resolveFile: resolveCastDestinationFile,
    resolveRoot: resolveCastDestinationRoot,
    resolveOutputNames: resolveCastDestinationOutputNames,
  } as unknown as DestinationResolver<K>;
}

function locationResolver<K extends 'location.sheet' | 'location.hero' | 'location.world'>(): DestinationResolver<K> {
  return {
    resolveFile: resolveLocationDestinationFile,
    resolveRoot: resolveLocationDestinationRoot,
    resolveOutputNames: resolveLocationDestinationOutputNames,
  } as unknown as DestinationResolver<K>;
}

function propResolver<K extends 'prop.sheet' | 'prop.hero'>(): DestinationResolver<K> {
  return {
    resolveFile: resolvePropDestinationFile,
    resolveRoot: resolvePropDestinationRoot,
    resolveOutputNames: resolvePropDestinationOutputNames,
  } as unknown as DestinationResolver<K>;
}

function lookbookResolver<K extends 'visualLanguage.lookbookImage' | 'visualLanguage.lookbookSheet'>(): DestinationResolver<K> {
  return {
    resolveFile: resolveLookbookDestinationFile,
    resolveRoot: resolveLookbookDestinationRoot,
    resolveOutputNames: resolveLookbookDestinationOutputNames,
  } as unknown as DestinationResolver<K>;
}

function resolverFor<K extends DestinationKind>(
  destination: Extract<ProjectAssetFileDestination, { kind: K }>
): DestinationResolver<K> {
  const resolver = destinationResolvers[destination.kind];
  if (!resolver) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_UNSUPPORTED_DESTINATION',
      `Unsupported project asset file destination: ${JSON.stringify(destination)}.`
    );
  }
  return resolver as unknown as DestinationResolver<K>;
}
