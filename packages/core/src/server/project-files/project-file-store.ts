import type { ProjectRelativePath } from '../../client/index.js';

/** What a Project file or folder is, without its contents. */
export interface ProjectFileStat {
  kind: 'file' | 'folder';
  size: number;
  modifiedMs: number;
}

/** One entry of a Project folder listing. */
export interface ProjectFileEntry extends ProjectFileStat {
  path: ProjectRelativePath;
}

/**
 * How a Project file's bytes reach a client: a file on this computer that the
 * local Studio server streams, or a stored object that the cloud front door
 * streams.
 */
export type ProjectFileDelivery =
  | { kind: 'localFile'; absolutePath: string }
  | { kind: 'storedObject'; key: string; sha256: string; size: number; contentType: string };

/**
 * Every access to the files of one open Project. Paths are Project-relative.
 *
 * Metadata operations are synchronous and may run inside a Project database
 * transaction. Content operations are asynchronous and are refused inside a
 * transaction with CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION, so the same Core
 * code runs where file contents live in remote storage.
 */
export interface ProjectFileStore {
  exists(projectPath: ProjectRelativePath): boolean;
  stat(projectPath: ProjectRelativePath): ProjectFileStat | null;
  /**
   * The folder's entries, sorted by path; recursive listings include every
   * descendant. A symbolic link inside the folder (only a store on a local disk
   * can meet one) is refused with CORE_PROJECT_FILE_PATH_INVALID, unless
   * `symbolicLinks: 'skip'` leaves it out.
   */
  list(folder: ProjectRelativePath, options: { recursive: boolean; symbolicLinks?: 'refuse' | 'skip' }): ProjectFileEntry[];
  /** Creates the folder and any missing ancestors. */
  makeFolder(projectPath: ProjectRelativePath): void;
  /** Fails with CORE_PROJECT_FILE_EXISTS when the destination exists. */
  move(from: ProjectRelativePath, to: ProjectRelativePath): void;
  /** Fails with CORE_PROJECT_FILE_EXISTS when the destination exists. */
  copy(from: ProjectRelativePath, to: ProjectRelativePath): void;
  /** Removing a path that does not exist does nothing. */
  remove(projectPath: ProjectRelativePath, options: { recursive: boolean }): void;
  /** The SHA-256 of an existing file, as lowercase hex. */
  fingerprint(projectPath: ProjectRelativePath): string;
  deliver(projectPath: ProjectRelativePath): ProjectFileDelivery;

  readBytes(projectPath: ProjectRelativePath): Promise<Uint8Array>;
  readText(projectPath: ProjectRelativePath): Promise<string>;
  /** Replaces the file whole; readers never see a partial file. Missing folders are created. */
  writeBytes(projectPath: ProjectRelativePath, bytes: Uint8Array): Promise<ProjectFileStat>;
  writeText(projectPath: ProjectRelativePath, text: string): Promise<ProjectFileStat>;
  /**
   * Copies a file from outside the Project, such as a path on the person's
   * computer, to a Project path that does not exist yet. Where the Project has
   * no outside file system, this fails with
   * CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE.
   */
  importExternal(sourcePath: string, to: ProjectRelativePath): Promise<ProjectFileStat>;
}
