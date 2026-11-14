import path from 'node:path';
import { createDiagnosticError, StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '@gorenku/studio-core/server';
import { archiveFolderName } from '../files/archive-unpacking.js';
import { arrivedUploadPath, FRONT_DOOR_UPLOAD_LIMIT_BYTES, UPLOAD_LIMIT_BYTES, type UploadPlacement } from '../files/pending-uploads.js';

/** Where uploads land when the agent names no folder. */
export const DEFAULT_UPLOAD_FOLDER = 'tmp/uploads';

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** One renku_upload entry as the agent sends it. */
export interface UploadEntry {
  fileName?: string;
  size?: number;
  sha256?: string;
  url?: string;
  folder?: string;
  unpack?: boolean;
}

/** One entry, checked: a file the agent sends, or an address the front door fetches. */
export type UploadRequest =
  | { index: number; source: 'local'; size: number; sha256?: string; placement: UploadPlacement }
  | { index: number; source: 'url'; url: string; placement: UploadPlacement };

function uploadIssue(index: number, message: string): DiagnosticIssue {
  return createDiagnosticError('CLOUD_UPLOAD_INVALID', `uploads[${index}]: ${message}`, { path: ['uploads', String(index)] });
}

/** The same name the front door stores an upload under. */
export function safeUploadName(value: string): string {
  return value.replace(/[^A-Za-z0-9._ -]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 200) || 'upload';
}

/** The name a fetched address gets: its last path segment. */
function addressFileName(url: string | undefined): string {
  const segment = url === undefined ? '' : (new URL(url).pathname.split('/').pop() ?? '');
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The folder as a normalized Project path under tmp/, or the reason it is refused. */
function uploadFolder(folder: string): { folder: ProjectRelativePath } | { refused: string } {
  const normalized = path.posix.normalize(folder).replace(/\/+$/, '');
  if (path.posix.isAbsolute(folder) || folder.includes('\\') || !normalized.startsWith('tmp/')) {
    return { refused: `${folder} is not a folder under the project's tmp/ folder; pass a project-relative folder such as tmp/uploads/crops.` };
  }
  return { folder: normalized as ProjectRelativePath };
}

/** The issues of an entry's source: a file on the agent's computer with its size (and over 95 MB its SHA-256), or an address. */
function sourceIssues(entry: UploadEntry): string[] {
  const issues: string[] = [];
  if (entry.url !== undefined && (entry.size !== undefined || entry.sha256 !== undefined)) issues.push('Pass size and sha256 only for a file on your computer, not with url.');
  if (entry.url === undefined && (entry.fileName === undefined || entry.size === undefined)) issues.push('Pass either { fileName, size } or { url }.');
  if ((entry.size ?? 0) > UPLOAD_LIMIT_BYTES) issues.push(`${entry.fileName} is over 5 GB, which is the most one upload can be.`);
  if (entry.sha256 !== undefined && !SHA256_HEX.test(entry.sha256)) issues.push('sha256 must be the file\'s SHA-256 as 64 lowercase hex characters.');
  if (entry.url === undefined && (entry.size ?? 0) > FRONT_DOOR_UPLOAD_LIMIT_BYTES && entry.sha256 === undefined) {
    issues.push(`${entry.fileName} is over 95 MB, so it goes straight to storage and needs its SHA-256: pass sha256, computed on your computer with shasum -a 256 <file> (or sha256sum <file>), the 64 hex characters before the file name.`);
  }
  return issues;
}

function checkUpload(index: number, entry: UploadEntry, issues: DiagnosticIssue[]): UploadRequest | null {
  const before = issues.length;
  const fileName = safeUploadName(entry.fileName ?? addressFileName(entry.url));
  const folder = uploadFolder(entry.folder ?? DEFAULT_UPLOAD_FOLDER);
  if ('refused' in folder) issues.push(uploadIssue(index, folder.refused));
  if (entry.unpack && !archiveFolderName(fileName)) issues.push(uploadIssue(index, `${fileName} is not a .tar, .tar.gz or .tgz archive, so it cannot be unpacked.`));
  issues.push(...sourceIssues(entry).map((message) => uploadIssue(index, message)));
  if (issues.length > before || 'refused' in folder) return null;
  const placement: UploadPlacement = { folder: folder.folder, fileName, unpack: entry.unpack ?? false };
  return entry.url === undefined
    ? { index, source: 'local', size: entry.size!, ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }), placement }
    : { index, source: 'url', url: entry.url, placement };
}

/** Every entry's issues, collected before anything is fetched or linked; two entries may not arrive at one path. */
export function checkUploads(entries: readonly UploadEntry[]): UploadRequest[] {
  const issues: DiagnosticIssue[] = [];
  const requests: UploadRequest[] = [];
  const arrivals = new Map<string, number>();
  for (const [index, entry] of entries.entries()) {
    const request = checkUpload(index, entry, issues);
    if (!request) continue;
    const arrival = arrivedUploadPath(request.placement);
    if (arrivals.has(arrival)) issues.push(uploadIssue(index, `uploads[${arrivals.get(arrival)}] already arrives at ${arrival}.`));
    arrivals.set(arrival, index);
    requests.push(request);
  }
  if (issues.length > 0) {
    throw new StructuredError({
      code: 'CLOUD_UPLOAD_INVALID',
      message: `Nothing was uploaded: ${issues.map((issue) => issue.message).join(' ')}`,
      issues,
      suggestion: 'Pass { fileName, size } (with sha256 over 95 MB) for a file on your computer or { url } for a public address, each with an optional folder under tmp/.',
    });
  }
  return requests;
}
