import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileDelivery, ProjectFileStore } from '../project-files/project-file-store.js';
import type { AssetFile, AssetFilePage, ListedAssetFile } from '../../client/index.js';
import { ProjectDataError } from '../project-data-error.js';
import { openProjectSession } from '../database/lifecycle/active-session.js';
import { readAssetFileRecordIncludingDiscarded } from '../database/access/asset-files.js';
import type { ListAssetFilePageInput, ListAssetFilesInput, ResolveProjectAssetFileByIdInput, ResolveProjectAssetFileInput, ResolvedProjectAssetFile } from '../project-data-service-contracts.js';
import { isAssetFileAvailableInSession, listAssetFilePageInSession, listAssetFilesInSession, toAssetFile, toListedAssetFile } from './projection.js';
import { assetFileOwnerKey } from './owner-keys.js';

export function listAssetFilePage(input: ListAssetFilePageInput & { includeGenerationProvenance: true }): Promise<AssetFilePage>;
export function listAssetFilePage(input: ListAssetFilePageInput): Promise<AssetFilePage<ListedAssetFile>>;
export async function listAssetFilePage(input: ListAssetFilePageInput): Promise<AssetFilePage<ListedAssetFile>> {
  const { session } = await openProjectSession(input);
  try {
    const page = listAssetFilePageInSession(session, { ...input, localeId: input.locale?.localeId });
    return { ...page, items: page.items.map((assetFile) => toListedAssetFile(assetFile, input)) };
  } finally { session.close(); }
}

export async function listAssetFiles(input: ListAssetFilesInput): Promise<AssetFile[]> {
  const { session } = await openProjectSession(input);
  try {
    return listAssetFilesInSession(session, { ...input, localeId: input.locale?.localeId });
  } finally { session.close(); }
}

export async function resolveProjectAssetFile(input: ResolveProjectAssetFileInput): Promise<ResolvedProjectAssetFile> {
  const resolved = await resolveProjectAssetFileById(input);
  if (assetFileOwnerKey(resolved.assetFile.owner) !== assetFileOwnerKey(input.owner)) {
    throw new ProjectDataError('PROJECT_DATA090', 'Retained file is not owned by the requested owner.');
  }
  return resolved;
}

export async function resolveProjectAssetFileById(input: ResolveProjectAssetFileByIdInput): Promise<ResolvedProjectAssetFile> {
  const { session, files } = await openProjectSession(input);
  try {
    return resolveAssetFileInSession({ session, files, assetFileId: input.assetFileId });
  } finally { session.close(); }
}

export function resolveAssetFileInSession(input: { session: DatabaseSession; files: ProjectFileStore; assetFileId: string }): ResolvedProjectAssetFile {
  const record = readAssetFileRecordIncludingDiscarded(input.session, input.assetFileId);
  if (!record || !isAssetFileAvailableInSession(input.session, record)) {
    throw new ProjectDataError(record ? 'CORE_PROJECT_ASSET_FILE_DISCARDED' : 'CORE_PROJECT_ASSET_FILE_NOT_FOUND', `Retained file is unavailable: ${input.assetFileId}.`);
  }
  const assetFile = toAssetFile(record);
  let delivery: ProjectFileDelivery;
  try {
    if (input.files.stat(assetFile.projectRelativePath)?.kind !== 'file') { throw new TypeError('Not a regular file'); }
    delivery = input.files.deliver(assetFile.projectRelativePath);
  } catch (error) {
    if (error instanceof ProjectDataError) { throw error; }
    throw new ProjectDataError('CORE_PROJECT_ASSET_FILE_NOT_FOUND', `Retained file is missing or unreadable: ${assetFile.projectRelativePath}.`);
  }
  if (delivery.kind !== 'localFile') {
    throw new ProjectDataError('CORE_PROJECT_ASSET_FILE_NOT_LOCAL', `Retained file is not stored on this computer: ${assetFile.projectRelativePath}.`);
  }
  return { assetFile, absolutePath: delivery.absolutePath };
}
