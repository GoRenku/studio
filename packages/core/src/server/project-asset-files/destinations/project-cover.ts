import type { ProjectRelativePath } from '../../../client/index.js';
import { normalizeProjectRelativePath } from '../../files/project-relative-paths.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import { fixedFileStem } from '../naming/safe-segments.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type ProjectCoverDestinationKind = 'project.cover';

export function resolveProjectCoverDestinationFile(
  input: DestinationFileInput<ProjectCoverDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveProjectCoverDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('cover'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveProjectCoverDestinationRoot(
  _input: DestinationRootInput<ProjectCoverDestinationKind>
): ProjectRelativePath {
  return normalizeProjectRelativePath('covers');
}

export function resolveProjectCoverDestinationOutputNames(
  input: DestinationOutputNamesInput<ProjectCoverDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveProjectCoverDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('cover'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}
