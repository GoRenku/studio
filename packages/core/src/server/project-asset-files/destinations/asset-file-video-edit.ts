import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';
import { readAssetFileRecord } from '../../database/access/asset-files.js';
import { readAssetFileRecordIncludingDiscarded } from '../../database/access/asset-files.js';
import { normalizeProjectRelativePath } from '../../files/project-relative-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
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

type AssetFileVideoEditDestinationKind = 'assetFile.videoEdit';

export function resolveAssetFileVideoEditDestinationFile(
  input: DestinationFileInput<AssetFileVideoEditDestinationKind>,
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    files: input.files,
    parent: resolveAssetFileVideoEditDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('edited-video'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

export function resolveAssetFileVideoEditDestinationRoot(
  input: DestinationRootInput<AssetFileVideoEditDestinationKind>,
): ProjectRelativePath {
  const assetFile = readAssetFileRecordIncludingDiscarded(input.session, input.destination.sourceAssetFileId);
  const file = readAssetFileRecord(input.session, input.destination.sourceAssetFileId);
  if (
    !assetFile
    || assetFile.discardedAt
    || assetFile.availability !== 'ready'
    || assetFile.mediaKind !== 'video'
    || !file
    || file.mediaKind !== 'video'
  ) {
    throw sourceInvalid();
  }
  const sourcePath = normalizeProjectRelativePath(file.projectRelativePath);
  const parent = path.posix.dirname(sourcePath);
  if (parent === '.') {
    throw new ProjectDataError(
      'CORE_VIDEO_EDIT_SOURCE_INVALID',
      'video.edit requires its source AssetFile to be stored in a registered Project directory.',
    );
  }
  return normalizeProjectRelativePath(parent);
}

export function resolveAssetFileVideoEditDestinationOutputNames(
  input: DestinationOutputNamesInput<AssetFileVideoEditDestinationKind>,
): string[] {
  return allocateProjectAssetFileNames({
    files: input.files,
    parent: resolveAssetFileVideoEditDestinationRoot(input),
    namingMode: input.namingMode,
    generatedBaseName: fixedFileStem('edited-video'),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    outputFormatHint: input.outputFormatHint,
    count: input.outputCount,
    reservedProjectRelativePaths: input.reservedProjectRelativePaths,
  });
}

function sourceInvalid(): ProjectDataError {
  return new ProjectDataError(
    'CORE_VIDEO_EDIT_SOURCE_INVALID',
    'video.edit requires an active registered video AssetFile.',
  );
}
