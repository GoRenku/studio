import type { ProjectRelativePath } from '../../../client/index.js';
import { ProjectDataError } from '../../project-data-error.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import { requireShotPlanStorageContext } from './shot-plan.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type ShotPlanVideoReferenceDestinationKind = 'shotPlan.videoReference';

export function resolveShotPlanVideoReferenceDestinationFile(
  input: DestinationFileInput<ShotPlanVideoReferenceDestinationKind>
): ProjectRelativePath {
  validateReferenceMedia(input);
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveShotPlanVideoReferenceDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: input.destination.role,
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveShotPlanVideoReferenceDestinationRoot(
  input: DestinationRootInput<ShotPlanVideoReferenceDestinationKind>
): ProjectRelativePath {
  return requireShotPlanStorageContext(input.session, input.destination.shotPlanId).root;
}

export function resolveShotPlanVideoReferenceDestinationOutputNames(
  input: DestinationOutputNamesInput<ShotPlanVideoReferenceDestinationKind>
): string[] {
  validateReferenceMedia(input);
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveShotPlanVideoReferenceDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: input.destination.role,
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function validateReferenceMedia(input: Pick<DestinationFileInput<ShotPlanVideoReferenceDestinationKind>, 'destination' | 'mediaKind'>): void {
  if (input.mediaKind === 'image') {
    return;
  }
  if (input.destination.role === 'reference' && (input.mediaKind === 'video' || input.mediaKind === 'audio')) {
    return;
  }
  throw new ProjectDataError('CORE_SHOT_PLAN_REFERENCE_MEDIA_INVALID', 'Only reference media may contain video or audio; frame and storyboard Assets require images.');
}
