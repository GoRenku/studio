import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import type { ProjectRelativePath } from '../../../client/index.js';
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

export function resolveShotPlanVideoDestinationFile(
  input: DestinationFileInput<'shotPlan.video'> | DestinationFileInput<'shotPlan.previs'>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveShotPlanVideoDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: videoFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveShotPlanVideoDestinationRoot(
  input: DestinationRootInput<'shotPlan.video'> | DestinationRootInput<'shotPlan.previs'>
): ProjectRelativePath {
  const root = requireShotPlanStorageContext(input.session, input.destination.shotPlanId).root;
  return input.destination.kind === 'shotPlan.previs'
    ? joinProjectRelativePath(root, 'previs', 'renders')
    : root;
}

export function resolveShotPlanVideoDestinationOutputNames(
  input: DestinationOutputNamesInput<'shotPlan.video'> | DestinationOutputNamesInput<'shotPlan.previs'>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveShotPlanVideoDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: videoFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function videoFileStem(
  input:
    | DestinationFileInput<'shotPlan.video'> | DestinationFileInput<'shotPlan.previs'>
    | DestinationOutputNamesInput<'shotPlan.video'> | DestinationOutputNamesInput<'shotPlan.previs'>
): string {
  if (input.destination.kind === 'shotPlan.previs') {
    return 'previs';
  }
  const context = requireShotPlanStorageContext(input.session, input.destination.shotPlanId);
  return `s${context.scenePathSegment}-p${context.shotPlanDisplayNumber}-video`;
}
