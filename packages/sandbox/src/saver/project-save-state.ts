/** What the Saver knows about one project between cycles, seeded by restore. */
export interface ProjectSaveState {
  projectId: string;
  latestSaveId: string | null;
  databaseDigest: string | null;
  fileListDigest: string | null;
  /** Hashes already in storage for this project. */
  storedHashes: Set<string>;
  /** Temporary file path (relative to tmp/) to its size and modification time. */
  temporaryFiles: Map<string, string>;
}

/** The file list saved with each save: every project file by path, with its stored-file hash. */
export interface SavedFileList {
  version: 1;
  projectId: string;
  projectFolder: string;
  files: SavedFileEntry[];
}

export interface SavedFileEntry {
  path: string;
  hash: string;
  size: number;
  modifiedMs: number;
}

export function emptyProjectSaveState(projectId: string): ProjectSaveState {
  return { projectId, latestSaveId: null, databaseDigest: null, fileListDigest: null, storedHashes: new Set(), temporaryFiles: new Map() };
}

export function temporaryFileSignature(size: number, modifiedMs: number): string {
  return `${size}:${Math.trunc(modifiedMs)}`;
}

/** Save ids are UTC times, sortable as text: 20261110T221503123Z. */
export function newSaveId(now = new Date()): string {
  return now.toISOString().replaceAll('-', '').replaceAll(':', '').replace('.', '');
}
