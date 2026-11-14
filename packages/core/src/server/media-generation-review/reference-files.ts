import type { ProjectRelativePath } from '../../client/project/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readAssetFileRecordByPath } from '../database/access/asset-files.js';
import { resolveAssetFileInSession } from '../asset-files/resources.js';
import { isAssetFileAvailableInSession } from '../asset-files/projection.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { resolveFaceMaskedReferenceFile } from '../face-masked-references/index.js';

type ReferenceFileResolution =
  | { status: 'available'; absolutePath: string; mimeType?: string; mediaKind: string; faceMaskedSource?: ProjectRelativePath }
  | { status: 'unavailable' | 'untracked' };

export async function resolveMediaGenerationReferenceFile(input: {
  session: DatabaseSession; projectFolder: string; files: ProjectFileStore; projectRelativePath: ProjectRelativePath;
}): Promise<ReferenceFileResolution> {
  const record = readAssetFileRecordByPath(input.session, input.projectRelativePath);
  if (!record) {
    const faceMasked = resolveFaceMaskedReferenceFile(input);
    if (faceMasked) { return faceMasked; }
    return { status: input.files.stat(input.projectRelativePath)?.kind === 'file' ? 'untracked' : 'unavailable' };
  }
  if (!isAssetFileAvailableInSession(input.session, record)) { return { status: 'unavailable' }; }
  try {
    const resolved = resolveAssetFileInSession({ ...input, assetFileId: record.id });
    return { status: 'available', absolutePath: resolved.absolutePath, mimeType: record.mimeType ?? undefined, mediaKind: record.mediaKind };
  } catch (error) {
    if (error instanceof ProjectDataError && error.code === 'CORE_PROJECT_ASSET_FILE_NOT_FOUND') {
      return { status: 'unavailable' };
    }
    throw error;
  }
}
