import type { ProjectRelativePath } from '../../../client/index.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import { requireProp } from '../owner-lookups.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import {
  fixedFileStem,
  requiredSemanticFileStem,
} from '../naming/safe-segments.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type PropDestinationKind = 'prop.sheet' | 'prop.hero';

export function resolvePropDestinationFile(
  input: DestinationFileInput<PropDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolvePropDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: propGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolvePropDestinationRoot(
  input: DestinationRootInput<PropDestinationKind>
): ProjectRelativePath {
  const prop = requireProp(input.session, input.destination.propId);
  return joinProjectRelativePath('props', prop.handle);
}

export function resolvePropDestinationOutputNames(
  input: DestinationOutputNamesInput<PropDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolvePropDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: propGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function propGeneratedFileStem(
  input:
    | DestinationFileInput<PropDestinationKind>
    | DestinationOutputNamesInput<PropDestinationKind>
): string {
  if (input.namingMode.kind === 'external') {
    return 'external';
  }
  return input.destination.kind === 'prop.sheet'
    ? requiredSemanticFileStem(input.destination.semanticName, 'sheet')
    : fixedFileStem('hero');
}
