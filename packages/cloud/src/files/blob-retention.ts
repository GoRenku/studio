import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { listAllObjects } from './bucket-listing.js';

/** A blob no row names is kept this long after its release, as long as point-in-time restore reaches back. */
export const RELEASED_BLOB_LIFETIME_MS = 30 * 24 * 60 * 60_000;
/** R2 deletes at most this many keys in one call. */
const KEYS_PER_DELETE = 1000;

/** A blob no Project file, pending upload or earlier release names; bound with its key three times. */
const UNNAMED_BLOB = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM project_file WHERE blob_key = ?)
  AND NOT EXISTS (SELECT 1 FROM pending_upload WHERE blob_key = ?)
  AND NOT EXISTS (SELECT 1 FROM released_blob WHERE blob_key = ?)`;

/**
 * The deletion of a Project's released blobs. A blob that no
 * `project_file` row names any more is recorded in `released_blob` when it is
 * released, and deleted from R2 once every restorable point in time is past
 * its release: thirty days. The ProjectObject's alarm is set for the first
 * deletion due, and only while one is.
 */
export class BlobRetention {
  readonly #storage: DurableSqlStorage;
  readonly #bucket: R2Bucket;
  readonly #blobPrefix: string;
  readonly #scheduleExpiry: (atMs: number) => Promise<void>;

  constructor(input: { storage: DurableSqlStorage; bucket: R2Bucket; blobPrefix: string; scheduleExpiry(atMs: number): Promise<void> }) {
    this.#storage = input.storage;
    this.#bucket = input.bucket;
    this.#blobPrefix = input.blobPrefix;
    this.#scheduleExpiry = input.scheduleExpiry;
  }

  /** Sets the alarm for the first released blob's deletion, when a blob is released. */
  async scheduleDeletion(): Promise<void> {
    const first = this.#storage.sql.exec<{ first: number | null }>('SELECT MIN(released_ms) AS first FROM released_blob').toArray()[0]?.first ?? null;
    if (first !== null) await this.#scheduleExpiry(first + RELEASED_BLOB_LIFETIME_MS);
  }

  /**
   * Deletes from R2 the blobs released thirty days ago or longer, then their
   * rows, then sets the alarm for the next deletion. A blob a row names again,
   * as after a restore, is not released any more and stays.
   */
  async deleteDue(now = Date.now()): Promise<number> {
    let deleted = 0;
    for (;;) {
      const keys = this.#storage.transactionSync(() => {
        this.#storage.sql.exec(`DELETE FROM released_blob WHERE EXISTS (SELECT 1 FROM project_file WHERE project_file.blob_key = released_blob.blob_key)
          OR EXISTS (SELECT 1 FROM pending_upload WHERE pending_upload.blob_key = released_blob.blob_key)`);
        return this.#storage.sql
          .exec<{ blob_key: string }>('SELECT blob_key FROM released_blob WHERE released_ms <= ? ORDER BY released_ms LIMIT ?', now - RELEASED_BLOB_LIFETIME_MS, KEYS_PER_DELETE)
          .toArray()
          .map((row) => row.blob_key);
      });
      if (keys.length === 0) break;
      await this.#bucket.delete(keys);
      this.#storage.transactionSync(() => {
        for (const key of keys) this.#storage.sql.exec('DELETE FROM released_blob WHERE blob_key = ?', key);
      });
      deleted += keys.length;
      if (keys.length < KEYS_PER_DELETE) break;
    }
    await this.scheduleDeletion();
    return deleted;
  }

  /**
   * Lists the Project's own blobs in R2 and records each one that no row
   * names as released now, as after a point-in-time restore: the blobs of
   * files added after the restored time are then deleted thirty days later,
   * unless the restore is undone first. Answers how many were released.
   */
  async releaseUnnamedBlobs(now = Date.now()): Promise<number> {
    const { objects } = await listAllObjects(this.#bucket, { prefix: this.#blobPrefix });
    const released = this.#storage.transactionSync(() => {
      let count = 0;
      for (const { key } of objects) {
        if (this.#storage.sql.exec(UNNAMED_BLOB, key, key, key).toArray().length === 0) continue;
        this.#storage.sql.exec('INSERT INTO released_blob (blob_key, released_ms) VALUES (?, ?)', key, now);
        count += 1;
      }
      return count;
    });
    await this.scheduleDeletion();
    return released;
  }
}
