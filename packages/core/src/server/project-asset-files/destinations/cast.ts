import type { ProjectRelativePath } from '../../../client/index.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import { requireCastMember } from '../owner-lookups.js';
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

type CastDestinationKind =
  | 'cast.characterSheet'
  | 'cast.profile'
  | 'cast.castingCandidate'
  | 'cast.voiceSample';

export function resolveCastDestinationFile(
  input: DestinationFileInput<CastDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveCastDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: castGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveCastDestinationRoot(
  input: DestinationRootInput<CastDestinationKind>
): ProjectRelativePath {
  const castMember = requireCastMember(input.session, input.destination.castMemberId);
  return input.destination.kind === 'cast.castingCandidate'
    ? joinProjectRelativePath('cast', castMember.handle, 'casting')
    : joinProjectRelativePath('cast', castMember.handle);
}

export function resolveCastDestinationOutputNames(
  input: DestinationOutputNamesInput<CastDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveCastDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: castGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function castGeneratedFileStem(
  input:
    | DestinationFileInput<CastDestinationKind>
    | DestinationOutputNamesInput<CastDestinationKind>
): string {
  if (input.namingMode.kind === 'external') {
    return 'external';
  }
  if (input.destination.kind === 'cast.characterSheet') {
    return requiredSemanticFileStem(input.destination.semanticName, 'sheet');
  }
  if (input.destination.kind === 'cast.profile') {
    return fixedFileStem('profile');
  }
  if (input.destination.kind === 'cast.castingCandidate') {
    return fixedFileStem('candidate');
  }
  return requiredSemanticFileStem(input.destination.referenceName);
}
