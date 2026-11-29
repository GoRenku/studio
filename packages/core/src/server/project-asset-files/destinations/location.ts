import type { ProjectRelativePath } from '../../../client/index.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import { requireLocation } from '../owner-lookups.js';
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

type LocationDestinationKind = 'location.sheet' | 'location.hero' | 'location.world';

export function resolveLocationDestinationFile(
  input: DestinationFileInput<LocationDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveLocationDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: locationGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveLocationDestinationRoot(
  input: DestinationRootInput<LocationDestinationKind>
): ProjectRelativePath {
  const location = requireLocation(input.session, input.destination.locationId);
  return joinProjectRelativePath('locations', location.handle);
}

export function resolveLocationDestinationOutputNames(
  input: DestinationOutputNamesInput<LocationDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveLocationDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: locationGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function locationGeneratedFileStem(
  input:
    | DestinationFileInput<LocationDestinationKind>
    | DestinationOutputNamesInput<LocationDestinationKind>
): string {
  if (input.namingMode.kind === 'external') {
    return 'external';
  }
  if (input.destination.kind === 'location.sheet') {
    return requiredSemanticFileStem(input.destination.semanticName, 'sheet');
  }
  return fixedFileStem(
    input.destination.kind === 'location.world' ? 'world' : 'hero'
  );
}
