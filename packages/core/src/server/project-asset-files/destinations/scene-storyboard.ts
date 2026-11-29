import type { ProjectRelativePath } from '../../../client/index.js';
import { formatProductionNumberForDisplay, isProductionNumber } from '../../../client/production-numbers.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import { fixedFileStem } from '../naming/safe-segments.js';
import { requireSceneStorageContext } from '../owner-lookups.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
  allocateProjectRelativeFolderPath,
} from '../path-allocation.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type SceneStoryboardDestinationKind = 'scene.storyboardImage';

export function allocateSceneStoryboardIterationFolder(input: {
  session: DestinationRootInput<SceneStoryboardDestinationKind>['session'];
  files: ProjectFileStore;
  sceneId: string;
}): ProjectRelativePath {
  const scene = requireSceneStorageContext(input.session, input.sceneId);
  const parent = joinProjectRelativePath('storyboards', scene.pathSegment);
  return allocateProjectRelativeFolderPath({
    files: input.files,
    parent,
    baseName: `${String(nextStoryboardIterationNumber(input.files, parent)).padStart(2, '0')}-iteration`,
  });
}

export function resolveSceneStoryboardDestinationFile(
  input: DestinationFileInput<SceneStoryboardDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveSceneStoryboardDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: storyboardBeatFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveSceneStoryboardDestinationRoot(
  input: DestinationRootInput<SceneStoryboardDestinationKind>
): ProjectRelativePath {
  const scene = requireSceneStorageContext(input.session, input.destination.sceneId);
  const expectedParent = joinProjectRelativePath('storyboards', scene.pathSegment);
  if (!input.destination.iterationFolder.startsWith(`${expectedParent}/`)) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_STORYBOARD_ITERATION_MISMATCH',
      `Storyboard iteration does not belong to Scene ${input.destination.sceneId}.`
    );
  }
  return input.destination.iterationFolder;
}

export function resolveSceneStoryboardDestinationOutputNames(
  input: DestinationOutputNamesInput<SceneStoryboardDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveSceneStoryboardDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: storyboardBeatFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function storyboardBeatFileStem(
  input:
    | DestinationFileInput<SceneStoryboardDestinationKind>
    | DestinationOutputNamesInput<SceneStoryboardDestinationKind>
): string {
  if (!isProductionNumber(input.destination.beatNumber)) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_BEAT_NUMBER_INVALID',
      `Storyboard Beat number is invalid: ${input.destination.beatNumber}.`
    );
  }
  const scene = requireSceneStorageContext(input.session, input.destination.sceneId);
  return fixedFileStem(
    `s${scene.pathSegment}-b${formatProductionNumberForDisplay(input.destination.beatNumber)}-image`
  );
}

function nextStoryboardIterationNumber(
  files: ProjectFileStore,
  parent: ProjectRelativePath
): number {
  for (let index = 0; index < 1000; index += 1) {
    const candidate = joinProjectRelativePath(parent, `${String(index).padStart(2, '0')}-iteration`);
    if (!files.exists(candidate)) {
      return index;
    }
  }
  throw new ProjectDataError(
    'PROJECT_ASSET_FILE_FOLDER_ALLOCATION_FAILED',
    'Could not allocate a storyboard iteration folder.'
  );
}
