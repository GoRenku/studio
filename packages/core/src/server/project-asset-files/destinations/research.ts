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

type ResearchDestinationKind = 'research';

export function resolveResearchDestinationFile(
  input: DestinationFileInput<ResearchDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveResearchDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('research'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveResearchDestinationRoot(
  _input: DestinationRootInput<ResearchDestinationKind>
): ProjectRelativePath {
  return normalizeProjectRelativePath('research');
}

export function resolveResearchDestinationOutputNames(
  input: DestinationOutputNamesInput<ResearchDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveResearchDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('research'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}
