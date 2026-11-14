import { createDiagnosticError, isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { archiveFolderName, unpackArchiveBlob } from './archive-unpacking.js';
import type { CloudProjectFileStore } from './cloud-project-file-store.js';

/** Files the agent sends up to this size pass through the front door; larger ones go straight to R2 with a presigned link. */
export const FRONT_DOOR_UPLOAD_LIMIT_BYTES = 95 * 1024 ** 2;
/** The most one upload can be: R2's limit for one upload. */
export const UPLOAD_LIMIT_BYTES = 5 * 1024 ** 3;
/** A pending upload whose bytes have not arrived by then is deleted. */
export const PENDING_UPLOAD_LIFETIME_MS = 7 * 24 * 60 * 60_000;

/** Where an upload lands in its Project: a folder under tmp/, its name, and whether a tar archive is unpacked there. */
export interface UploadPlacement {
  folder: ProjectRelativePath;
  fileName: string;
  unpack: boolean;
}

/**
 * An upload link issued for this Project. `sha256` is the agent's for a
 * presigned upload over the front-door limit, set when the link is made; a
 * front-door upload has none until its bytes arrive, when the front door
 * records the SHA-256 it computed while streaming them into the blob.
 */
export interface NewPendingUpload extends UploadPlacement {
  size: number;
  sha256: string | null;
}

type PendingUploadRow = {
  upload_id: string;
  blob_key: string;
  folder: string;
  file_name: string;
  size: number;
  unpack: number;
  sha256: string | null;
  created_ms: number;
};

/** The Project path an upload arrives at: the file in its folder, or the folder an archive unpacks into. */
export function arrivedUploadPath(placement: UploadPlacement): ProjectRelativePath {
  const name = placement.unpack ? archiveFolderName(placement.fileName) : placement.fileName;
  if (!name) {
    throw new StructuredError({
      code: 'CLOUD_UPLOAD_INVALID',
      message: `${placement.fileName} is not a .tar, .tar.gz or .tgz archive, so it cannot be unpacked.`,
      suggestion: 'Pass unpack only for tar archives.',
    });
  }
  return `${placement.folder}/${name}` as ProjectRelativePath;
}

function uploadNotFound(uploadId: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_UPLOAD_NOT_FOUND',
    message: `There is no pending upload ${uploadId}; its link may have expired or the file has arrived already.`,
    suggestion: 'Ask renku_upload for a new link.',
  });
}

function combinedFailure(errors: StructuredError[]): StructuredError {
  if (errors.length === 1) return errors[0]!;
  return new StructuredError({
    code: errors[0]!.code,
    message: errors.map((error) => error.message).join(' '),
    issues: errors.flatMap((error) => error.issues),
    suggestion: errors[0]!.suggestion,
  });
}

/**
 * The upload links issued for one Project, as rows of its `pending_upload`
 * table, and how their bytes become Project files. Each link names a new
 * blob key. A front-door upload has arrived once the front door recorded its
 * SHA-256; a presigned one once R2 holds its blob (one `head`), since R2
 * checked its bytes against the agent's SHA-256. An address the front door
 * fetched is recorded once its bytes are in their blob, with the SHA-256 it
 * computed. Arrived uploads become `project_file` rows before the next
 * renku_command; one that never arrives is deleted with its blob seven days
 * after its link was made.
 */
export class PendingUploads {
  readonly #storage: DurableSqlStorage;
  readonly #bucket: R2Bucket;
  readonly #files: CloudProjectFileStore;
  readonly #scheduleExpiry: (atMs: number) => Promise<void>;

  constructor(input: { storage: DurableSqlStorage; bucket: R2Bucket; files: CloudProjectFileStore; scheduleExpiry(atMs: number): Promise<void> }) {
    this.#storage = input.storage;
    this.#bucket = input.bucket;
    this.#files = input.files;
    this.#scheduleExpiry = input.scheduleExpiry;
  }

  /** Records a new upload link and the blob key its bytes go to. */
  async create(upload: NewPendingUpload, now = Date.now()): Promise<{ uploadId: string; blobKey: string; path: ProjectRelativePath }> {
    const path = arrivedUploadPath(upload);
    const uploadId = crypto.randomUUID();
    const blobKey = this.#files.newBlobKey();
    this.#storage.sql.exec(
      `INSERT INTO pending_upload (upload_id, blob_key, folder, file_name, size, unpack, sha256, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      uploadId, blobKey, upload.folder, upload.fileName, upload.size, upload.unpack ? 1 : 0, upload.sha256, now,
    );
    await this.#scheduleExpiry(now + PENDING_UPLOAD_LIFETIME_MS);
    return { uploadId, blobKey, path };
  }

  /** A new blob key for the bytes the front door fetches from an address, once their placement is checked. */
  fetchedBlobKey(placement: UploadPlacement): string {
    arrivedUploadPath(placement);
    return this.#files.newBlobKey();
  }

  /** The front door fetched an address into a blob of this Project: an upload that has arrived, placed with the others. */
  async recordFetched(placement: UploadPlacement, blob: { blobKey: string; sha256: string; size: number }, now = Date.now()): Promise<ProjectRelativePath> {
    const path = arrivedUploadPath(placement);
    if (!this.#files.isBlobKeyOfProject(blob.blobKey)) {
      throw new StructuredError({ code: 'CLOUD_UPLOAD_INVALID', message: `${blob.blobKey} is not a blob of this project.`, suggestion: 'Fetch the address again with renku_upload.' });
    }
    this.#storage.sql.exec(
      `INSERT INTO pending_upload (upload_id, blob_key, folder, file_name, size, unpack, sha256, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(), blob.blobKey, placement.folder, placement.fileName, blob.size, placement.unpack ? 1 : 0, blob.sha256, now,
    );
    await this.#scheduleExpiry(now + PENDING_UPLOAD_LIFETIME_MS);
    return path;
  }

  /** The blob key a front-door upload streams into, once its size is checked against its link. */
  frontDoorBlobKey(uploadId: string, size: number): string {
    const row = this.#row(uploadId);
    if (!row || row.size > FRONT_DOOR_UPLOAD_LIMIT_BYTES || row.sha256 !== null) throw uploadNotFound(uploadId);
    if (row.size !== size) {
      throw new StructuredError({
        code: 'CLOUD_UPLOAD_SIZE_MISMATCH',
        message: `This link expects exactly ${row.size} bytes, not ${size}.`,
        suggestion: 'Ask renku_upload for a new link with the file\'s exact size.',
      });
    }
    return row.blob_key;
  }

  /** The front door streamed a front-door upload's bytes into its blob and computed their SHA-256. */
  recordArrival(uploadId: string, arrival: { sha256: string; size: number }): void {
    const row = this.#row(uploadId);
    if (!row || row.size !== arrival.size || row.size > FRONT_DOOR_UPLOAD_LIMIT_BYTES) throw uploadNotFound(uploadId);
    this.#storage.sql.exec('UPDATE pending_upload SET sha256 = ? WHERE upload_id = ?', arrival.sha256, uploadId);
  }

  /**
   * Places every upload that has arrived, in the order its links were made;
   * one that cannot be placed, such as a refused archive, is dropped with its
   * blob, and after the others are placed the call fails naming it. Answers
   * the paths placed.
   */
  async placeArrived(): Promise<ProjectRelativePath[]> {
    const placed: ProjectRelativePath[] = [];
    const refused: StructuredError[] = [];
    for (const row of this.#rows()) {
      try {
        if (!(await this.#arrived(row))) continue;
        placed.push(await this.#place(row));
      } catch (error) {
        if (!isStructuredError(error)) throw error;
        refused.push(error);
        this.#storage.sql.exec('DELETE FROM pending_upload WHERE upload_id = ?', row.upload_id);
        await this.#bucket.delete(row.blob_key);
      }
    }
    if (refused.length > 0) throw combinedFailure(refused);
    return placed;
  }

  /** Sets the alarm for the first pending upload's deletion, as when the object starts. */
  async scheduleFirstExpiry(): Promise<void> {
    const first = this.#rows()[0];
    if (first) await this.#scheduleExpiry(first.created_ms + PENDING_UPLOAD_LIFETIME_MS);
  }

  /** Deletes the uploads whose bytes never arrived within their lifetime, then schedules the next deletion due. */
  async deleteExpired(now = Date.now()): Promise<void> {
    const expired = this.#rows().filter((row) => row.created_ms + PENDING_UPLOAD_LIFETIME_MS <= now);
    for (const row of expired) {
      this.#storage.sql.exec('DELETE FROM pending_upload WHERE upload_id = ?', row.upload_id);
    }
    if (expired.length > 0) await this.#bucket.delete(expired.map((row) => row.blob_key));
    const next = this.#rows()[0];
    if (next) await this.#scheduleExpiry(next.created_ms + PENDING_UPLOAD_LIFETIME_MS);
  }

  async #arrived(row: PendingUploadRow): Promise<boolean> {
    if (row.size <= FRONT_DOOR_UPLOAD_LIMIT_BYTES) return row.sha256 !== null;
    const stored = await this.#bucket.head(row.blob_key);
    if (stored && stored.size !== row.size) {
      throw new StructuredError({
        code: 'CLOUD_UPLOAD_SIZE_MISMATCH',
        message: `${row.file_name} arrived with ${stored.size} bytes; its link expects ${row.size}.`,
        issues: [createDiagnosticError('CLOUD_UPLOAD_SIZE_MISMATCH', `${row.file_name}: ${stored.size} bytes arrived, ${row.size} expected.`, { path: ['uploads', row.file_name] })],
        suggestion: 'Ask renku_upload for a new link with the file\'s exact size and SHA-256.',
      });
    }
    return stored !== null;
  }

  async #place(row: PendingUploadRow): Promise<ProjectRelativePath> {
    const placement = { folder: row.folder as ProjectRelativePath, fileName: row.file_name, unpack: row.unpack === 1 };
    const path = arrivedUploadPath(placement);
    const blob = { blobKey: row.blob_key, sha256: row.sha256!, size: row.size };
    const forget = () => void this.#storage.sql.exec('DELETE FROM pending_upload WHERE upload_id = ?', row.upload_id);
    if (!placement.unpack) {
      this.#files.placeBlob(path, blob, forget);
      return path;
    }
    await unpackArchiveBlob({ bucket: this.#bucket, files: this.#files, archive: { ...blob, fileName: row.file_name }, target: path, alsoInTransaction: forget });
    // The archive itself never became a Project file.
    await this.#bucket.delete(row.blob_key);
    return path;
  }

  #rows(): PendingUploadRow[] {
    return this.#storage.sql.exec<PendingUploadRow>('SELECT * FROM pending_upload ORDER BY created_ms, upload_id').toArray();
  }

  #row(uploadId: string): PendingUploadRow | null {
    return this.#storage.sql.exec<PendingUploadRow>('SELECT * FROM pending_upload WHERE upload_id = ?', uploadId).toArray()[0] ?? null;
  }
}
