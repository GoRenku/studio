/** What a save writer knows about one project between saves: the save it builds on and what storage already holds. */
export interface ProjectSaveState {
  projectId: string;
  latestSaveId: string | null;
  databaseDigest: string | null;
  fileListDigest: string | null;
  /** Hashes already in storage for this project. */
  storedHashes: Set<string>;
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
  return { projectId, latestSaveId: null, databaseDigest: null, fileListDigest: null, storedHashes: new Set() };
}

/** Save ids are UTC times, sortable as text: 20261110T221503123Z. */
export function newSaveId(now = new Date()): string {
  return now.toISOString().replaceAll('-', '').replaceAll(':', '').replace('.', '');
}
