import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';
import { resolveAssetFileInSession } from '../../asset-files/resources.js';
import { normalizeProjectRelativePath } from '../../files/project-relative-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import {
  allocateProjectAssetFileNames,
  allocateProjectAssetFilePath,
} from '../path-allocation.js';
import type {
  DestinationFileInput,
  DestinationOutputNamesInput,
  DestinationRootInput,
} from './types.js';

type ImageEditDestinationKind = 'assetFile.imageEdit';

export function resolveAssetFileImageEditDestinationFile(
  input: DestinationFileInput<ImageEditDestinationKind>,
): ProjectRelativePath {
  return allocateProjectAssetFilePath({
    ...input,
    parent: resolveAssetFileImageEditDestinationRoot(input),
    generatedBaseName: 'edited-image',
  });
}

export function resolveAssetFileImageEditDestinationRoot(
  input: DestinationRootInput<ImageEditDestinationKind>,
): ProjectRelativePath {
  const { assetFile } = resolveAssetFileInSession({
    ...input,
    assetFileId: input.destination.sourceAssetFileId,
  });
  if (assetFile.mediaKind !== 'image') {
    throw new ProjectDataError(
      'CORE_IMAGE_EDIT_SOURCE_INVALID',
      'image.edit requires an active registered image AssetFile.',
    );
  }
  return normalizeProjectRelativePath(path.posix.dirname(assetFile.projectRelativePath));
}

export function resolveAssetFileImageEditDestinationOutputNames(
  input: DestinationOutputNamesInput<ImageEditDestinationKind>,
): string[] {
  return allocateProjectAssetFileNames({
    ...input,
    parent: resolveAssetFileImageEditDestinationRoot(input),
    generatedBaseName: 'edited-image',
    count: input.outputCount,
  });
}
