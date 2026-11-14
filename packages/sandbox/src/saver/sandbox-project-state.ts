import { emptyProjectSaveState, type ProjectSaveState, type SavedFileEntry } from '@gorenku/studio-core/server/cloud-saves';

/** What the Saver knows about one project between cycles, seeded by restore. */
export interface SandboxProjectState extends ProjectSaveState {
  /**
   * The project's files as the saved view shows them for this wake. Every save
   * is this list with the change layer applied; it does not move with later
   * saves, because the change layer keeps every change since the wake.
   */
  savedFiles: SavedFileEntry[];
  /** Temporary files this wake has put in storage (path relative to tmp/ to size and modification time). */
  temporaryFiles: Map<string, string>;
  /** Temporary files this wake has deleted from storage, so a deletion is sent once. */
  deletedTemporaryFiles: Set<string>;
}

export function emptySandboxProjectState(projectId: string): SandboxProjectState {
  return { ...emptyProjectSaveState(projectId), savedFiles: [], temporaryFiles: new Map(), deletedTemporaryFiles: new Set() };
}

export function temporaryFileSignature(size: number, modifiedMs: number): string {
  return `${size}:${Math.trunc(modifiedMs)}`;
}
