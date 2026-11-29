import { readStudioApiToken, studioApiFetch } from './studio-api-fetch';
import type {
  ProjectSupportingFileInformation, ProjectSupportingFilePage, RecoverableMutationReport,
} from '@gorenku/studio-core/client';
import { readStudioApiError } from './studio-api-errors';
import { uploadFileBatch } from './file-uploads';
import { downloadStudioFile } from './file-downloads';

export interface SupportingFileInformationResponse extends ProjectSupportingFileInformation {
  folderActionLabel: string;
}

export async function readProjectSupportingFiles(projectName: string, cursor?: string | null): Promise<ProjectSupportingFilePage> {
  const search = new URLSearchParams({ limit: '60' });
  if (cursor) search.set('cursor', cursor);
  return readResponse(await studioApiFetch(`${supportingFilesUrl(projectName)}?${search}`));
}

export async function uploadSupportingMaterial(projectName: string, files: File[]): Promise<void> {
  await uploadFileBatch(supportingFilesUrl(projectName), files);
}

export async function readSupportingFileInformation(projectName: string, assetFileId: string): Promise<SupportingFileInformationResponse> {
  return readResponse(await studioApiFetch(`${supportingFilesUrl(projectName)}/${encodeURIComponent(assetFileId)}/information`));
}

export async function discardSupportingFile(projectName: string, assetFileId: string): Promise<RecoverableMutationReport> {
  return readResponse(await studioApiFetch(`${supportingFilesUrl(projectName)}/${encodeURIComponent(assetFileId)}`, {
    method: 'DELETE', headers: mutationHeaders(),
  }));
}

export async function openSupportingFileFolder(projectName: string, assetFileId: string): Promise<void> {
  await readResponse(await studioApiFetch(`${supportingFilesUrl(projectName)}/${encodeURIComponent(assetFileId)}/open-folder`, {
    method: 'POST', headers: mutationHeaders(),
  }));
}

export function downloadSupportingFile(projectName: string, assetFileId: string): void {
  downloadStudioFile(`${supportingFilesUrl(projectName)}/${encodeURIComponent(assetFileId)}/download`);
}

export function openSupportingFileTab(projectName: string, assetFileId: string): void {
  window.open(`${supportingFilesUrl(projectName)}/${encodeURIComponent(assetFileId)}/content`, '_blank', 'noopener,noreferrer');
}

function supportingFilesUrl(projectName: string): string {
  return `/studio-api/projects/${encodeURIComponent(projectName)}/supporting-files`;
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) throw await readStudioApiError(response);
  return response.json() as Promise<T>;
}

function mutationHeaders(): Record<string, string> {
  const token = readStudioApiToken();
  return { 'X-Renku-Studio-Token': token };
}
