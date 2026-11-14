import { assertAssetFileOwnerExists } from '../asset-files/ownership.js';
import { assetFileOwnerKey } from '../asset-files/owner-keys.js';
import type { AssetFileOwner } from '../../client/asset-files.js';
import type { ProjectRelativePath } from '../../client/index.js';
import {
  insertAssetFileRecord,
  readAssetFileRecord,
  type AssetFileRecord,
} from '../database/access/asset-files.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { mimeTypeForProjectPath } from './file-operations.js';
import { resolveDurableDestinationFile } from './destinations/registry.js';
import { assertDurableProjectAssetFilePath } from './path-guards.js';
import { validateProjectReferenceFileInput } from './reference-validation.js';
import type {
  PersistProjectAssetFileInput,
  ProjectAssetFileWriteSet,
  ProjectMediaKind,
  RetainedAssetFileMetadata,

} from './types.js';

export function persistProjectAssetFile(
  input: PersistProjectAssetFileInput & { writeSet?: ProjectAssetFileWriteSet }
): AssetFileRecord {
  const source = validateProjectReferenceFileInput({
    files: input.files,
    projectRelativePath: input.sourceProjectRelativePath,
    mediaKind: input.mediaKind,
  });
  for (let attempt = 0; attempt < collisionAttemptLimit(input); attempt += 1) {
    const destination = resolveDurableDestinationFile({
      session: input.session,
      files: input.files,
      destination: input.destination,
      namingMode: input.namingMode,
      sourceProjectRelativePath: source.projectRelativePath,
      mediaKind: input.mediaKind,
      now: input.now,
    });
    try {
      return persistProjectAssetFileAtDestination({
        session: input.session,
        files: input.files,
        assetFileId: input.assetFileId,
        owner: input.owner,
        assetFileMetadata: input.assetFileMetadata,
        mediaKind: input.mediaKind,
        sourceProjectRelativePath: source.projectRelativePath,
        destinationProjectRelativePath: destination,
        mimeType: input.mimeType,
        width: input.width,
        height: input.height,
        durationSeconds: input.durationSeconds,
        now: input.now,
        writeSet: input.writeSet,
      });
    } catch (error) {
      if (!isDestinationConflict(error)) {
        throw error;
      }
    }
  }
  throw destinationCollisionFailure(input.namingMode.kind);
}

export function removeCopiedProjectAssetFile(
  files: ProjectFileStore,
  projectRelativePath: ProjectRelativePath
): void {
  assertDurableProjectAssetFilePath(projectRelativePath);
  files.remove(projectRelativePath, { recursive: false });
}

export function persistProjectAssetFileAtDestination(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  assetFileId: string;
  owner: AssetFileOwner;
  assetFileMetadata: RetainedAssetFileMetadata;
  mediaKind: ProjectMediaKind;
  sourceProjectRelativePath: ProjectRelativePath;
  destinationProjectRelativePath: ProjectRelativePath;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  now: string;
  writeSet?: ProjectAssetFileWriteSet;
}): AssetFileRecord {
  assertAssetFileOwnerExists(input.session, input.owner);
  assertDurableProjectAssetFilePath(input.destinationProjectRelativePath);
  let copied = false;
  try {
    if (input.sourceProjectRelativePath !== input.destinationProjectRelativePath) {
      try {
        input.files.copy(input.sourceProjectRelativePath, input.destinationProjectRelativePath);
      } catch (error) {
        if (isProjectFileExistsError(error)) {
          throw destinationConflict(input.destinationProjectRelativePath);
        }
        if (error instanceof ProjectDataError) {
          throw error;
        }
        if (!fileIsReadable(input.files, input.sourceProjectRelativePath)) {
          throw sourceReadFailure(input.sourceProjectRelativePath);
        }
        throw destinationWriteFailure(input.destinationProjectRelativePath);
      }
      copied = true;
      input.writeSet?.recordCreatedFile(input.destinationProjectRelativePath);
    }
    const stats = input.files.stat(input.destinationProjectRelativePath);
    if (stats?.kind !== 'file') {
      throw new ProjectDataError(
        'PROJECT_ASSET_FILE_DESTINATION_NOT_FOUND',
        `Persisted project asset file was not found: ${input.destinationProjectRelativePath}.`
      );
    }
    let contentHash: string;
    try {
      contentHash = input.files.fingerprint(input.destinationProjectRelativePath);
    } catch {
      throw destinationWriteFailure(input.destinationProjectRelativePath);
    }
    insertAssetFileRecord(input.session, {
      ...input.assetFileMetadata,
      ownerKey: assetFileOwnerKey(input.owner),
      availability: 'ready',
      id: input.assetFileId,
        projectRelativePath: input.destinationProjectRelativePath,
      mimeType: input.mimeType ?? mimeTypeForProjectPath(input.destinationProjectRelativePath, input.mediaKind),
      mediaKind: input.mediaKind,
      sizeBytes: stats.size,
      contentHash,
      width: input.width,
      height: input.height,
      durationSeconds: input.durationSeconds,
      createdAt: input.now,
      updatedAt: input.now,
    });
    return requireInsertedAssetFile(input.session, { assetFileId: input.assetFileId });
  } catch (error) {
    if (copied && !input.writeSet) {
      removeCopiedProjectAssetFile(
        input.files,
        input.destinationProjectRelativePath
      );
    }
    throw error;
  }
}

function collisionAttemptLimit(input: PersistProjectAssetFileInput): number {
  return input.namingMode.kind === 'generated' ? 16 : 1000;
}

function isDestinationConflict(error: unknown): boolean {
  return error instanceof ProjectDataError &&
    error.code === 'PROJECT_ASSET_FILE_DESTINATION_CONFLICT';
}

function isProjectFileExistsError(error: unknown): boolean {
  return error instanceof ProjectDataError &&
    error.code === 'CORE_PROJECT_FILE_EXISTS';
}

function fileIsReadable(files: ProjectFileStore, projectRelativePath: ProjectRelativePath): boolean {
  try {
    files.fingerprint(projectRelativePath);
    return true;
  } catch {
    return false;
  }
}

function sourceReadFailure(projectRelativePath: ProjectRelativePath): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_ASSET_FILE_SOURCE_READ_FAILED',
    `Project asset file source could not be read: ${projectRelativePath}.`,
    { suggestion: 'Choose a readable regular source file and retry.' }
  );
}

function destinationWriteFailure(
  projectRelativePath: ProjectRelativePath,
): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_ASSET_FILE_DESTINATION_WRITE_FAILED',
    `Project asset file destination could not be written: ${projectRelativePath}.`,
    {
      suggestion:
        'Check that the Project folder is writable and has sufficient free space, then retry.',
    }
  );
}

function destinationConflict(path: ProjectRelativePath): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_ASSET_FILE_DESTINATION_CONFLICT',
    `Project asset file destination already exists: ${path}.`
  );
}

function destinationCollisionFailure(
  namingMode: PersistProjectAssetFileInput['namingMode']['kind']
): ProjectDataError {
  return new ProjectDataError(
    namingMode === 'generated'
      ? 'PROJECT_ASSET_FILE_GENERATION_TOKEN_ALLOCATION_FAILED'
      : 'PROJECT_ASSET_FILE_EXTERNAL_NAME_ALLOCATION_FAILED',
    `Could not allocate an exclusive ${namingMode} project asset file destination.`
  );
}

function requireInsertedAssetFile(
  session: DatabaseSession,
  input: { assetFileId: string }
): AssetFileRecord {
  const row = readAssetFileRecord(session, input.assetFileId);
  if (!row) {
    throw new ProjectDataError(
      'PROJECT_ASSET_FILE_INSERT_FAILED',
      `Project asset file record was not inserted: ${input.assetFileId}.`
    );
  }
  return row;
}
