import { requireInspirationFolderRecord } from '../../database/access/inspiration-folders.js';
import { ProjectDataError } from '../../project-data-error.js';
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

type InspirationDestinationKind = 'inspiration';

export function resolveInspirationDestinationFile(
  input: DestinationFileInput<InspirationDestinationKind>
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveInspirationDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('inspiration'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveInspirationDestinationRoot(
  input: DestinationRootInput<InspirationDestinationKind>
): ProjectRelativePath {
  const folder = requireInspirationFolderRecord(input.session, input.destination.folderId);
  const root = normalizeProjectRelativePath(folder.projectRelativePath);
  if (!root.startsWith('visual-language/inspiration/')) {
    throw new ProjectDataError('CORE_REFERENCE_FILE_DESTINATION_INVALID', 'Inspiration directory must stay inside visual-language/inspiration/.');
  }
  return root;
}

export function resolveInspirationDestinationOutputNames(
  input: DestinationOutputNamesInput<InspirationDestinationKind>
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveInspirationDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('inspiration'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}
