import fs from 'node:fs';
import type { ProjectRelativePath } from '../../client/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readAssetFileRecord } from '../database/access/asset-files.js';
import { isAssetFileAvailableInSession } from '../asset-files/projection.js';
import { normalizeProjectRelativePath, resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { assertProjectFilePathWithoutSymlinks } from '../project-asset-files/path-guards.js';
import { faceMaskedPathFor } from '../project-asset-files/index.js';
import { ProjectDataError } from '../project-data-error.js';

export interface FaceMaskTarget {
  sourceAssetFileId: string;
  sourceProjectRelativePath: ProjectRelativePath;
  faceMaskedProjectRelativePath: ProjectRelativePath;
  faceMaskedAbsolutePath: string;
  exists: boolean;
}

export function readFaceMaskTarget(input: {
  session: DatabaseSession;
  projectFolder: string;
  assetFileId: string;
}): FaceMaskTarget {
  if (typeof input.assetFileId !== 'string' || !input.assetFileId.trim()) {
    throw sourceInvalid('Provide the source image Asset file id.');
  }
  const source = readAssetFileRecord(input.session, input.assetFileId);
  if (!source || !isAssetFileAvailableInSession(input.session, source)) {
    throw sourceInvalid(`Source Asset file is missing, discarded, or not ready: ${input.assetFileId}.`);
  }
  if (source.mediaKind !== 'image') {
    throw sourceInvalid(`Source Asset file is not an image: ${input.assetFileId}.`);
  }
  const sourcePath = normalizeProjectRelativePath(source.projectRelativePath);
  const destination = faceMaskedPathFor(sourcePath);
  if (destination === null) {
    throw sourceInvalid('The source file name cannot have a face-masked copy.');
  }
  assertProjectFilePathWithoutSymlinks(input.projectFolder, destination);
  const faceMaskedAbsolutePath = resolveProjectRelativePath(input.projectFolder, destination);
  return {
    sourceAssetFileId: source.id,
    sourceProjectRelativePath: sourcePath,
    faceMaskedProjectRelativePath: destination,
    faceMaskedAbsolutePath,
    exists: fs.existsSync(faceMaskedAbsolutePath),
  };
}

function sourceInvalid(message: string): ProjectDataError {
  return new ProjectDataError('CORE_FACE_MASKED_REFERENCE_SOURCE_INVALID', message);
}
