import type { ProjectRelativePath } from '../../../client/index.js';
import { requireLookbookRecordById } from '../../database/access/lookbook.js';
import { joinProjectRelativePath } from '../../files/project-relative-paths.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import { requiredSemanticFileStem } from '../naming/safe-segments.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type LookbookDestinationKind =
  | 'visualLanguage.lookbookImage'
  | 'visualLanguage.lookbookSheet';

export function resolveLookbookDestinationFile(
  input: DestinationFileInput<LookbookDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveLookbookDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: lookbookGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveLookbookDestinationRoot(
  input: DestinationRootInput<LookbookDestinationKind>
): ProjectRelativePath {
  const lookbook = requireLookbookRecordById(input.session, input.destination.lookbookId);
  return joinProjectRelativePath('visual-language', 'lookbooks', lookbook.kind);
}

export function resolveLookbookDestinationOutputNames(
  input: DestinationOutputNamesInput<LookbookDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveLookbookDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: lookbookGeneratedFileStem(input),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function lookbookGeneratedFileStem(
  input:
    | DestinationFileInput<LookbookDestinationKind>
    | DestinationOutputNamesInput<LookbookDestinationKind>
): string {
  if (input.namingMode.kind === 'external') {
    return 'external';
  }
  return input.destination.kind === 'visualLanguage.lookbookSheet'
    ? requiredSemanticFileStem(input.destination.semanticName, 'sheet')
    : requiredSemanticFileStem(input.destination.semanticName);
}
