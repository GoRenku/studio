import { invalidStorageRequest } from './storage-errors.js';

/**
 * Where everything lives in the bucket. Every key an account can reach starts
 * with accounts/<accountId>/; nothing else in this module builds keys.
 */
export interface AccountScope {
  accountId: string;
}

const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const SAVE_ID = /^\d{8}T\d{9}Z$/;
const HASH = /^[a-f0-9]{64}$/;

export function accountPrefix(scope: AccountScope): string {
  return `accounts/${scope.accountId}/`;
}

export function projectsPrefix(scope: AccountScope): string {
  return `${accountPrefix(scope)}projects/`;
}

export function projectPrefix(scope: AccountScope, projectId: string): string {
  return `${projectsPrefix(scope)}${requireProjectId(projectId)}/`;
}

export function storedFileKey(scope: AccountScope, projectId: string, hash: string): string {
  return `${projectPrefix(scope, projectId)}stored-files/${requireHash(hash)}`;
}

/** Where a link's hold on a stored file is kept, so retention keeps the file while the link is valid. */
export function storedFileHoldKey(scope: AccountScope, projectId: string, hash: string): string {
  return `${storedFileHoldsPrefix(scope, projectId)}${requireHash(hash)}`;
}

export function storedFileHoldsPrefix(scope: AccountScope, projectId: string): string {
  return `${projectPrefix(scope, projectId)}stored-file-holds/`;
}

export function savesPrefix(scope: AccountScope, projectId: string): string {
  return `${projectPrefix(scope, projectId)}saves/`;
}

export type SavePiece = 'database' | 'file-list';

const SAVE_PIECE_FILES: Readonly<Record<SavePiece, string>> = {
  database: 'database.sqlite.gz',
  'file-list': 'file-list.json.gz',
};

export function savePieceKey(scope: AccountScope, projectId: string, saveId: string, piece: SavePiece): string {
  return `${savesPrefix(scope, projectId)}${requireSaveId(saveId)}/${SAVE_PIECE_FILES[piece]}`;
}

export function saveRecordKey(scope: AccountScope, projectId: string, saveId: string): string {
  return `${savesPrefix(scope, projectId)}${requireSaveId(saveId)}/save.json`;
}

export function latestSaveKey(scope: AccountScope, projectId: string): string {
  return `${savesPrefix(scope, projectId)}latest.json`;
}

export function temporaryFilesPrefix(scope: AccountScope, projectId: string): string {
  return `${projectPrefix(scope, projectId)}temporary-files/`;
}

export function temporaryFileKey(scope: AccountScope, projectId: string, relativePath: string): string {
  return `${temporaryFilesPrefix(scope, projectId)}${requireRelativePath(relativePath)}`;
}

export function uploadsPrefix(scope: AccountScope): string {
  return `${accountPrefix(scope)}uploads/`;
}

/** An agent upload waiting to be pulled into its project's tmp/uploads/ folder. */
export function uploadKey(scope: AccountScope, projectName: string, uploadId: string, fileName: string): string {
  return `${uploadsPrefix(scope)}${requireUploadSegment(projectName)}/${requireUploadSegment(uploadId)}/${requireUploadSegment(fileName)}`;
}

export function uploadPlacementsPrefix(scope: AccountScope): string {
  return `${accountPrefix(scope)}upload-placements/`;
}

/**
 * Where an upload's folder and unpack choice are kept, as custom metadata,
 * from the moment its link is made: a large upload goes straight to R2 from
 * the agent, so the front door never writes that object itself.
 */
export function uploadPlacementKey(scope: AccountScope, projectName: string, uploadId: string): string {
  return `${uploadPlacementsPrefix(scope)}${requireUploadSegment(projectName)}/${requireUploadSegment(uploadId)}`;
}

/** A pending upload's key relative to the uploads prefix: <project>/<uploadId>/<fileName>. */
export function requireUploadRelativeKey(value: string): string {
  const segments = value.split('/');
  if (segments.length !== 3) {
    throw invalidStorageRequest(`Invalid upload key: ${value}.`);
  }
  segments.forEach(requireUploadSegment);
  return value;
}

const UPLOAD_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,199}$/;

function requireUploadSegment(value: string): string {
  if (!UPLOAD_SEGMENT.test(value) || value.includes('..')) {
    throw invalidStorageRequest(`Invalid upload name: ${value}.`);
  }
  return value;
}

export function settingsArchiveKey(scope: AccountScope): string {
  return `${accountPrefix(scope)}settings/account-folders.json.gz`;
}

export function isSavePiece(value: string): value is SavePiece {
  return value in SAVE_PIECE_FILES;
}

export function requireProjectId(value: string): string {
  if (!PROJECT_ID.test(value)) {
    throw invalidStorageRequest(`Invalid project id: ${value}.`);
  }
  return value;
}

export function requireSaveId(value: string): string {
  if (!SAVE_ID.test(value)) {
    throw invalidStorageRequest(`Invalid save id: ${value}. Save ids are UTC times like 20261110T221503123Z.`);
  }
  return value;
}

export function requireHash(value: string): string {
  if (!HASH.test(value)) {
    throw invalidStorageRequest(`Invalid stored file hash: ${value}. Expected a lowercase SHA-256 hex digest.`);
  }
  return value;
}

/** A project-relative path: forward slashes, no empty, "." or ".." segments. */
export function requireRelativePath(value: string): string {
  const segments = value.split('/');
  if (value.length === 0 || value.length > 1024 || value.includes('\\') || segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw invalidStorageRequest(`Invalid temporary file path: ${value}.`);
  }
  return value;
}
