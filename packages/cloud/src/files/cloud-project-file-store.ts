import {
  contentTypeForProjectFile,
  externalProjectFileSourceUnavailable,
  PROJECT_TMP_ROOT,
  projectFileContentInTransaction,
  projectFileExists,
  projectFileNotAFile,
  projectFileNotFound,
  projectFilePathInvalid,
  projectFolderNotEmpty,
  validateProjectFilePath,
  type ProjectFileDelivery,
  type ProjectFileEntry,
  type ProjectFileStat,
  type ProjectFileStore,
  type ProjectRelativePath,
} from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { SAMPLE_FILM_KEY_PREFIX } from '../sample-film/published-sample-film.js';
import { fileBlobMissing, fileIndexNotEmpty } from './file-store-errors.js';
import { projectBlobPrefix } from './project-blob-keys.js';

type FileRow = {
  path: string;
  kind: 'file' | 'folder';
  blob_key: string | null;
  sha256: string | null;
  size: number;
  modified_ms: number;
  content_type: string | null;
};

type StoredFileRow = FileRow & { kind: 'file'; blob_key: string; sha256: string; content_type: string };

/** A blob in the bucket, named by its key, with its SHA-256 and size in bytes. */
export interface StoredBlob {
  blobKey: string;
  sha256: string;
  size: number;
}

/** One file of the index, with the blob that holds its bytes. */
export interface StoredFile extends StoredBlob {
  path: ProjectRelativePath;
  contentType: string;
  modifiedMs: number;
}

/**
 * One entry of a Project's index written whole, as a Project arrives with its
 * files already in the bucket: a folder, or a file with the blob that holds it.
 */
export type IndexedProjectEntry =
  | { kind: 'folder'; path: string; modifiedMs: number }
  | { kind: 'file'; path: string; modifiedMs: number; size: number; sha256: string; blobKey: string };

/** The rows of a path and everything under it. */
const SUBTREE = '(path = ? OR (path > ? AND path < ?))';

function subtreeBindings(projectPath: string): string[] {
  // '/' sorts just before '0', so the descendants of `a` are the paths between `a/` and `a0`.
  return [projectPath, `${projectPath}/`, `${projectPath}0`];
}

/** The folders above a path, outermost first. */
function ancestorsOf(projectPath: string): string[] {
  const segments = projectPath.split('/');
  return segments.slice(1).map((_, index) => segments.slice(0, index + 1).join('/'));
}

function isInside(projectPath: string, folder: string): boolean {
  return projectPath.startsWith(`${folder}/`);
}

function toStat(row: FileRow): ProjectFileStat {
  return { kind: row.kind, size: row.size, modifiedMs: row.modified_ms };
}

function toStoredFile(row: StoredFileRow): StoredFile {
  return { path: row.path as ProjectRelativePath, blobKey: row.blob_key, sha256: row.sha256, size: row.size, contentType: row.content_type, modifiedMs: row.modified_ms };
}

function byPath(left: ProjectFileEntry, right: ProjectFileEntry): number {
  return left.path < right.path ? -1 : Number(left.path > right.path);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The files of one Project in the cloud: an index in the ProjectObject's
 * SQLite (`project_file`) and immutable blobs in R2. Metadata operations are
 * SQL only; content operations read or write one blob and are refused inside
 * a database transaction. A write puts a new blob, then points the path's row
 * at it; a blob no row names any more goes to `released_blob`.
 */
export class CloudProjectFileStore implements ProjectFileStore {
  readonly #storage: DurableSqlStorage;
  readonly #bucket: R2Bucket;
  readonly #blobPrefix: string;
  readonly #inTransaction: () => boolean;

  constructor(input: { storage: DurableSqlStorage; bucket: R2Bucket; accountId: string; projectId: string; inTransaction: () => boolean }) {
    this.#storage = input.storage;
    this.#bucket = input.bucket;
    this.#blobPrefix = projectBlobPrefix(input);
    this.#inTransaction = input.inTransaction;
  }

  exists(projectPath: ProjectRelativePath): boolean {
    return this.stat(projectPath) !== null;
  }

  stat(projectPath: ProjectRelativePath): ProjectFileStat | null {
    const row = this.#row(this.#validate(projectPath));
    return row ? toStat(row) : null;
  }

  list(folder: ProjectRelativePath, options: { recursive: boolean; symbolicLinks?: 'refuse' | 'skip' }): ProjectFileEntry[] {
    const row = this.#row(this.#validate(folder));
    if (!row) throw projectFileNotFound(folder);
    if (row.kind !== 'folder') throw projectFilePathInvalid(folder, 'Only a folder can be listed.');
    const [, lower, upper] = subtreeBindings(folder);
    const directChildren = options.recursive ? '' : ' AND instr(substr(path, length(?) + 1), \'/\') = 0';
    const bindings = options.recursive ? [lower, upper] : [lower, upper, lower];
    return this.#storage.sql
      .exec<FileRow>(`SELECT * FROM project_file WHERE path > ? AND path < ?${directChildren}`, ...bindings)
      .toArray()
      .map((entry) => ({ path: entry.path as ProjectRelativePath, ...toStat(entry) }))
      .sort(byPath);
  }

  makeFolder(projectPath: ProjectRelativePath): void {
    this.#validate(projectPath);
    this.#storage.transactionSync(() => {
      const row = this.#row(projectPath);
      if (row?.kind === 'file') throw projectFileExists(projectPath);
      this.#makeFolders(projectPath, [...ancestorsOf(projectPath), projectPath]);
    });
  }

  move(from: ProjectRelativePath, to: ProjectRelativePath): void {
    this.#validate(from);
    this.#validate(to);
    this.#storage.transactionSync(() => {
      const source = this.#prepareDestination(from, to, 'moved');
      this.#storage.sql.exec(
        `UPDATE project_file SET path = ? || substr(path, length(?) + 1) WHERE ${SUBTREE}`,
        to, from, ...subtreeBindings(from),
      );
      if (source.kind === 'file') this.#storage.sql.exec('UPDATE project_file SET content_type = ? WHERE path = ?', contentTypeForProjectFile(to), to);
    });
  }

  copy(from: ProjectRelativePath, to: ProjectRelativePath): void {
    this.#validate(from);
    this.#validate(to);
    this.#storage.transactionSync(() => {
      const source = this.#prepareDestination(from, to, 'copied');
      // A copy names the same blobs: blobs never change, so nothing is copied in R2.
      this.#storage.sql.exec(
        `INSERT INTO project_file (path, kind, blob_key, sha256, size, modified_ms, content_type)
         SELECT ? || substr(path, length(?) + 1), kind, blob_key, sha256, size, ?, content_type FROM project_file WHERE ${SUBTREE}`,
        to, from, Date.now(), ...subtreeBindings(from),
      );
      if (source.kind === 'file') this.#storage.sql.exec('UPDATE project_file SET content_type = ? WHERE path = ?', contentTypeForProjectFile(to), to);
    });
  }

  remove(projectPath: ProjectRelativePath, options: { recursive: boolean }): void {
    this.#validate(projectPath);
    this.#storage.transactionSync(() => {
      const row = this.#row(projectPath);
      if (!row) return;
      if (row.kind === 'folder' && !options.recursive && this.#hasChildren(projectPath)) throw projectFolderNotEmpty(projectPath);
      const blobKeys = this.#storage.sql
        .exec<{ blob_key: string }>(`SELECT DISTINCT blob_key FROM project_file WHERE ${SUBTREE} AND blob_key IS NOT NULL`, ...subtreeBindings(projectPath))
        .toArray()
        .map((entry) => entry.blob_key);
      this.#storage.sql.exec(`DELETE FROM project_file WHERE ${SUBTREE}`, ...subtreeBindings(projectPath));
      this.#releaseUnnamed(blobKeys);
    });
  }

  fingerprint(projectPath: ProjectRelativePath): string {
    return this.#requireFile(projectPath).sha256;
  }

  deliver(projectPath: ProjectRelativePath): ProjectFileDelivery {
    const row = this.#requireFile(projectPath);
    return { kind: 'storedObject', key: row.blob_key, sha256: row.sha256, size: row.size, contentType: row.content_type };
  }

  async readBytes(projectPath: ProjectRelativePath): Promise<Uint8Array> {
    this.#refuseInTransaction(projectPath);
    const row = this.#requireFile(projectPath);
    const stored = await this.#bucket.get(row.blob_key);
    if (!stored) throw fileBlobMissing(projectPath, row.blob_key);
    return new Uint8Array(await stored.arrayBuffer());
  }

  async readText(projectPath: ProjectRelativePath): Promise<string> {
    // Like the local store, a byte order mark stays in the text.
    return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(await this.readBytes(projectPath));
  }

  async writeBytes(projectPath: ProjectRelativePath, bytes: Uint8Array): Promise<ProjectFileStat> {
    this.#refuseInTransaction(projectPath);
    this.#validate(projectPath);
    this.#assertWritable(projectPath);
    const sha256 = await sha256Hex(bytes);
    const blobKey = this.newBlobKey();
    await this.#bucket.put(blobKey, bytes, { sha256 });
    const row: StoredFileRow = {
      path: projectPath, kind: 'file', blob_key: blobKey, sha256, size: bytes.byteLength, modified_ms: Date.now(), content_type: contentTypeForProjectFile(projectPath),
    };
    try {
      this.#storage.transactionSync(() => this.#placeBlob(row));
    } catch (error) {
      // No row names the new blob, so it is deleted later like any released blob.
      this.#storage.transactionSync(() => this.#releaseUnnamed([blobKey]));
      throw error;
    }
    return toStat(row);
  }

  async writeText(projectPath: ProjectRelativePath, text: string): Promise<ProjectFileStat> {
    return await this.writeBytes(projectPath, new TextEncoder().encode(text));
  }

  /** A new key for a blob of this Project; nothing names it until a row does. */
  newBlobKey(): string {
    return `${this.#blobPrefix}${crypto.randomUUID()}`;
  }

  /** Whether a key names a blob of this Project's own. */
  isBlobKeyOfProject(blobKey: string): boolean {
    return blobKey.startsWith(this.#blobPrefix);
  }

  /**
   * Points a Project path at a blob already in the bucket, as an upload's
   * arrival does, creating missing folders; the blob it named before is
   * released. `alsoInTransaction` runs in the same transaction.
   */
  placeBlob(projectPath: ProjectRelativePath, blob: StoredBlob, alsoInTransaction: () => void = () => {}): ProjectFileStat {
    this.#validate(projectPath);
    const row: StoredFileRow = {
      path: projectPath, kind: 'file', blob_key: blob.blobKey, sha256: blob.sha256, size: blob.size, modified_ms: Date.now(), content_type: contentTypeForProjectFile(projectPath),
    };
    this.#storage.transactionSync(() => {
      this.#placeBlob(row);
      alsoInTransaction();
    });
    return toStat(row);
  }

  /**
   * Replaces a folder whole with blobs already in the bucket, as an unpacked
   * archive arrives: what the folder held is removed (its blobs released),
   * then each folder and file is placed. `alsoInTransaction` runs in the same
   * transaction.
   */
  replaceFolderWithBlobs(
    folder: ProjectRelativePath,
    contents: { folders: readonly ProjectRelativePath[]; files: readonly (StoredBlob & { path: ProjectRelativePath })[] },
    alsoInTransaction: () => void = () => {},
  ): void {
    this.#validate(folder);
    for (const path of [...contents.folders, ...contents.files.map((file) => file.path)]) {
      this.#validate(path);
      if (!isInside(path, folder)) throw projectFilePathInvalid(path, `It is not inside ${folder}.`);
    }
    this.#storage.transactionSync(() => {
      const blobKeys = this.#storage.sql
        .exec<{ blob_key: string }>(`SELECT DISTINCT blob_key FROM project_file WHERE ${SUBTREE} AND blob_key IS NOT NULL`, ...subtreeBindings(folder))
        .toArray()
        .map((entry) => entry.blob_key);
      this.#storage.sql.exec(`DELETE FROM project_file WHERE ${SUBTREE}`, ...subtreeBindings(folder));
      this.#releaseUnnamed(blobKeys);
      this.#makeFolders(folder, [...ancestorsOf(folder), folder]);
      for (const path of contents.folders) this.#makeFolders(path, [...ancestorsOf(path), path]);
      const now = Date.now();
      for (const file of contents.files) {
        this.#placeBlob({
          path: file.path, kind: 'file', blob_key: file.blobKey, sha256: file.sha256, size: file.size, modified_ms: now, content_type: contentTypeForProjectFile(file.path),
        });
      }
      alsoInTransaction();
    });
  }

  /** The file at a Project path with its blob. */
  storedFile(projectPath: ProjectRelativePath): StoredFile {
    return toStoredFile(this.#requireFile(projectPath));
  }

  /**
   * Every file of the Project with its blob, and every folder, by path, apart
   * from `tmp/`, which holds the work in progress of this Project's uploads,
   * answers and commands rather than its own files.
   */
  storedProject(): { files: StoredFile[]; folders: { path: ProjectRelativePath; modifiedMs: number }[] } {
    const rows = this.#storage.sql
      .exec<FileRow>(`SELECT * FROM project_file WHERE NOT ${SUBTREE} ORDER BY path`, ...subtreeBindings(PROJECT_TMP_ROOT))
      .toArray();
    return {
      files: rows.filter((row): row is StoredFileRow => row.kind === 'file').map(toStoredFile),
      folders: rows.filter((row) => row.kind === 'folder').map((row) => ({ path: row.path as ProjectRelativePath, modifiedMs: row.modified_ms })),
    };
  }

  /**
   * Writes the index of a Project whose files are in the bucket already, as
   * the published sample film or a Project moved in arrives: each folder and
   * file at its own time, into an index that holds nothing yet. The caller
   * holds the transaction that writes the Project's database too.
   */
  indexNewProject(entries: readonly IndexedProjectEntry[]): void {
    if (this.#storage.sql.exec('SELECT 1 FROM project_file LIMIT 1').toArray().length > 0) throw fileIndexNotEmpty();
    for (const entry of [...entries].sort((left, right) => (left.path < right.path ? -1 : Number(left.path > right.path)))) {
      const projectPath = this.#validate(entry.path as ProjectRelativePath);
      this.#makeFolders(projectPath, ancestorsOf(projectPath));
      if (entry.kind === 'folder') {
        this.#storage.sql.exec(
          "INSERT INTO project_file (path, kind, size, modified_ms) VALUES (?, 'folder', 0, ?) ON CONFLICT (path) DO UPDATE SET modified_ms = excluded.modified_ms WHERE kind = 'folder'",
          projectPath, entry.modifiedMs,
        );
        continue;
      }
      this.#storage.sql.exec(
        "INSERT INTO project_file (path, kind, blob_key, sha256, size, modified_ms, content_type) VALUES (?, 'file', ?, ?, ?, ?, ?)",
        projectPath, entry.blobKey, entry.sha256, entry.size, entry.modifiedMs, contentTypeForProjectFile(projectPath),
      );
    }
  }

  /** Every file under a folder, by path, with its blob; and every folder under it. */
  storedFolder(folder: ProjectRelativePath): { files: StoredFile[]; folders: ProjectRelativePath[] } {
    const entries = this.list(folder, { recursive: true });
    return {
      files: entries.filter((entry) => entry.kind === 'file').map((entry) => this.storedFile(entry.path)),
      folders: entries.filter((entry) => entry.kind === 'folder').map((entry) => entry.path),
    };
  }

  async importExternal(sourcePath: string, to: ProjectRelativePath): Promise<ProjectFileStat> {
    this.#refuseInTransaction(to);
    throw externalProjectFileSourceUnavailable(sourcePath);
  }

  /** Points the path's row at a blob just put, creating missing folders; the blob it named before is released. */
  #placeBlob(row: StoredFileRow): void {
    const projectPath = row.path as ProjectRelativePath;
    this.#assertWritable(projectPath);
    this.#makeFolders(projectPath, ancestorsOf(projectPath));
    const previous = this.#row(projectPath);
    this.#storage.sql.exec(
      `INSERT INTO project_file (path, kind, blob_key, sha256, size, modified_ms, content_type) VALUES (?, 'file', ?, ?, ?, ?, ?)
       ON CONFLICT (path) DO UPDATE SET blob_key = excluded.blob_key, sha256 = excluded.sha256, size = excluded.size,
         modified_ms = excluded.modified_ms, content_type = excluded.content_type`,
      row.path, row.blob_key, row.sha256, row.size, row.modified_ms, row.content_type,
    );
    if (previous?.blob_key) this.#releaseUnnamed([previous.blob_key]);
  }

  /** The source row, once the destination is free and its folders exist. */
  #prepareDestination(from: ProjectRelativePath, to: ProjectRelativePath, verb: 'moved' | 'copied'): FileRow {
    const source = this.#row(from);
    if (!source) throw projectFileNotFound(from);
    if (this.#row(to)) throw projectFileExists(to);
    if (isInside(to, from)) throw projectFilePathInvalid(to, `A folder cannot be ${verb} inside itself.`);
    this.#makeFolders(to, ancestorsOf(to));
    return source;
  }

  /** Creates each folder that has no row yet; `projectPath` is the path the folders are made for. */
  #makeFolders(projectPath: ProjectRelativePath, folders: string[]): void {
    const now = Date.now();
    for (const folder of folders) {
      const row = this.#row(folder);
      if (row?.kind === 'file') throw projectFilePathInvalid(projectPath, 'A folder of this Project path is a file.');
      if (!row) this.#storage.sql.exec("INSERT INTO project_file (path, kind, size, modified_ms) VALUES (?, 'folder', 0, ?)", folder, now);
    }
  }

  /** Refuses a write over a folder or below a file. */
  #assertWritable(projectPath: ProjectRelativePath): void {
    if (this.#row(projectPath)?.kind === 'folder') throw projectFileNotAFile(projectPath);
    if (ancestorsOf(projectPath).some((folder) => this.#row(folder)?.kind === 'file')) {
      throw projectFilePathInvalid(projectPath, 'A folder of this Project path is a file.');
    }
  }

  /** Records each blob that no row names any more, except the shared sample film's. */
  #releaseUnnamed(blobKeys: string[]): void {
    const now = Date.now();
    for (const blobKey of blobKeys.filter((key) => !key.startsWith(SAMPLE_FILM_KEY_PREFIX))) {
      this.#storage.sql.exec(
        `INSERT INTO released_blob (blob_key, released_ms) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM project_file WHERE blob_key = ?)
         ON CONFLICT (blob_key) DO UPDATE SET released_ms = excluded.released_ms`,
        blobKey, now, blobKey,
      );
    }
  }

  #hasChildren(folder: string): boolean {
    const [, lower, upper] = subtreeBindings(folder);
    return this.#storage.sql.exec('SELECT 1 FROM project_file WHERE path > ? AND path < ? LIMIT 1', lower, upper).toArray().length > 0;
  }

  #row(projectPath: string): FileRow | null {
    return this.#storage.sql.exec<FileRow>('SELECT * FROM project_file WHERE path = ?', projectPath).toArray()[0] ?? null;
  }

  #requireFile(projectPath: ProjectRelativePath): StoredFileRow {
    const row = this.#row(this.#validate(projectPath));
    if (!row) throw projectFileNotFound(projectPath);
    if (row.kind !== 'file') throw projectFileNotAFile(projectPath);
    return row as StoredFileRow;
  }

  /** Core's Project path rules; a trailing slash is refused too, because each path is one index key. */
  #validate(projectPath: ProjectRelativePath): ProjectRelativePath {
    validateProjectFilePath(projectPath);
    if (projectPath.endsWith('/')) throw projectFilePathInvalid(projectPath, 'A Project path must not end with a slash.');
    return projectPath;
  }

  #refuseInTransaction(projectPath: ProjectRelativePath): void {
    if (this.#inTransaction()) throw projectFileContentInTransaction(projectPath);
  }
}
