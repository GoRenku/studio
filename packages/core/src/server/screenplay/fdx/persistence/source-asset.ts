import type { ProjectRelativePath } from '../../../../client/index.js';
import { readAssetFileOwner } from '../../../asset-files/ownership.js';
import { readAssetFileRecordIncludingDiscarded } from '../../../database/access/asset-files.js';
import type { DatabaseSession } from '../../../database/lifecycle/store.js';
import { ProjectDataError } from '../../../project-data-error.js';
import { normalizeProjectRelativePath } from '../../../files/project-relative-paths.js';
import { resolveDurableDestinationFile } from '../../../project-asset-files/destinations/registry.js';
import { persistProjectAssetFileAtDestination } from '../../../project-asset-files/persistence.js';
import type { ProjectAssetFileWriteSet } from '../../../project-asset-files/types.js';
import type { ProjectFileStore } from '../../../project-files/project-file-store.js';
import type { FdxSource } from '../source.js';

export function persistFdxSourceAssetFile(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  source: FdxSource;
  /** The Project file holding the source's bytes. */
  stagedSourcePath: ProjectRelativePath;
  assetFileId: string;
  now: string;
  writeSet: ProjectAssetFileWriteSet;
}): void {
  const existingAssetFile = readAssetFileRecordIncludingDiscarded(input.session, input.assetFileId);
  if (existingAssetFile) {
    assertRetainedFdxSourceAssetFile(input);
    return;
  }
  const sourceProjectRelativePath = input.source.filename as ProjectRelativePath;
  const destinationProjectRelativePath = resolveDurableDestinationFile({
    session: input.session,
    files: input.files,
    destination: { kind: 'screenplay.source' },
    namingMode: { kind: 'external' },
    sourceProjectRelativePath,
    mediaKind: 'document',
    now: input.now,
  });
  const file = persistProjectAssetFileAtDestination({
    owner: { kind: 'project' },
    assetFileMetadata: {
      type: 'screenplay_source',
      title: input.source.filename,
      origin: 'imported'
    },
    session: input.session,
    files: input.files,
    assetFileId: input.assetFileId,
    mediaKind: 'document',
    sourceProjectRelativePath: input.stagedSourcePath,
    destinationProjectRelativePath,
    mimeType: 'application/xml',
    now: input.now,
    writeSet: input.writeSet,
  });
  if (file.contentHash !== input.source.sha256) {
    throw new ProjectDataError(
      'SCREENPLAY_FDX_SOURCE_CHANGED',
      'FDX source changed after it was read and before it was retained.',
      { suggestion: 'Save the source file, then run the import again.' },
    );
  }
}

export function assertRetainedFdxSourceAssetFile(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  source: FdxSource;
  assetFileId: string;
}): void {
  const existingAssetFile = readAssetFileRecordIncludingDiscarded(input.session, input.assetFileId);
  const owner = readAssetFileOwner(input.session, input.assetFileId);
  if (!existingAssetFile
    || existingAssetFile.discardedAt
    || existingAssetFile.type !== 'screenplay_source'
    || existingAssetFile.mediaKind !== 'document'
    || existingAssetFile.origin !== 'imported'
    || owner?.kind !== 'project'
    || existingAssetFile.mimeType !== 'application/xml'
    || existingAssetFile.contentHash !== input.source.sha256
    || !input.files.exists(normalizeProjectRelativePath(existingAssetFile.projectRelativePath))
    || input.files.fingerprint(normalizeProjectRelativePath(existingAssetFile.projectRelativePath)) !== input.source.sha256) {
    throw new ProjectDataError(
      'SCREENPLAY_FDX_SOURCE_DESTINATION_CONFLICT',
      `Retained FDX source identity conflicts with SHA-256 ${input.source.sha256}.`,
    );
  }
}
