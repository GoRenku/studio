import type { AssetFile } from '../../../client/asset-files.js';
import type {
  ProjectSupportingFile,
  ProjectSupportingFileInformation,
  ProjectSupportingFilePage,
} from '../../../client/screenplay/supporting-files.js';
import { listAssetFilePageInSession, readOwnedAssetFile } from '../../asset-files/projection.js';
import { openProjectSession } from '../../database/lifecycle/active-session.js';
import type { DatabaseSession } from '../../database/lifecycle/store.js';
import { normalizeProjectRelativePath } from '../../files/project-relative-paths.js';
import type { ResolvedProjectSupportingFile } from '../../project-data-service-contracts.js';
import { ProjectDataError } from '../../project-data-error.js';
import { screenplaySourceDeleteBlock } from '../fdx/persistence/import-record.js';

interface SupportingFileInput {
  projectName: string;
  homeDir?: string;
}

export async function listProjectSupportingFiles(
  input: SupportingFileInput & { cursor?: string | null; limit?: number },
): Promise<ProjectSupportingFilePage> {
  const { session } = await openProjectSession(input);
  try {
    const page = listAssetFilePageInSession(session, {
      owner: { kind: 'project' },
      types: ['screenplay_source', 'screenplay_supporting_material'],
      cursor: input.cursor,
      limit: input.limit,
    });
    return { items: page.items.map(toSupportingFile), nextCursor: page.nextCursor };
  } finally {
    session.close();
  }
}

export async function readProjectSupportingFileInformation(
  input: SupportingFileInput & { assetFileId: string },
): Promise<ProjectSupportingFileInformation> {
  const { session } = await openProjectSession(input);
  try {
    return { supportingFile: readSupportingFileInSession(session, input.assetFileId) };
  } finally {
    session.close();
  }
}

/** The supporting file and how its bytes reach a client. */
export async function resolveProjectSupportingFile(
  input: SupportingFileInput & { assetFileId: string },
): Promise<ResolvedProjectSupportingFile> {
  const { session, files } = await openProjectSession(input);
  try {
    const supportingFile = readSupportingFileInSession(session, input.assetFileId);
    const projectRelativePath = normalizeProjectRelativePath(supportingFile.assetFile.projectRelativePath);
    if (files.stat(projectRelativePath)?.kind !== 'file') {
      throw new ProjectDataError('CORE_PROJECT_ASSET_FILE_NOT_FOUND', 'The retained file is missing or unreadable.');
    }
    return { supportingFile, delivery: files.deliver(projectRelativePath) };
  } finally {
    session.close();
  }
}

function readSupportingFileInSession(session: DatabaseSession, assetFileId: string): ProjectSupportingFile {
  const assetFile = readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId });
  if (!assetFile) {
    throw invalidSupportingFile();
  }
  return toSupportingFile(assetFile);
}

function toSupportingFile(assetFile: AssetFile): ProjectSupportingFile {
  if (
    assetFile.owner.kind !== 'project'
    || !['screenplay_source', 'screenplay_supporting_material'].includes(assetFile.type)
  ) {
    throw invalidSupportingFile();
  }
  return {
    assetFile,
    sourceAssetFileId: assetFile.id,
    deleteBlock: screenplaySourceDeleteBlock(assetFile.type),
  };
}

function invalidSupportingFile(): ProjectDataError {
  return new ProjectDataError(
    'SCREENPLAY_SUPPORTING_FILE_INVALID_ASSET',
    'The supporting file must be an active Project-owned import with one retained source file.',
  );
}
