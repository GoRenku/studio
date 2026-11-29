import type { BlobRetention } from '../files/blob-retention.js';
import { LINK_LIFETIME_MS } from '../links/link-tokens.js';
import type { LibrarySummaryReporter } from './library-summary.js';

/** Durable Object point-in-time restore reaches back thirty days. */
export const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Upload links issued before a restore have expired this long after it, so the Project's blobs are listed once more then. */
export const RESTORE_RELISTING_DELAY_MS = LINK_LIFETIME_MS;
const RELISTING_DUE_KEY = 'restore/relisting-due-ms';

/** The storage calls of Durable Object point-in-time restore; tests pass fakes, as local workerd has none. */
export type RestoreBookmarks = Pick<DurableObjectStorage, 'getBookmarkForTime' | 'onNextSessionRestoreBookmark'>;

/**
 * Restore step 1: points the object's next start at its storage as it was at
 * `timeMs` (database and file index together), records the undo bookmark
 * through `recordUndo` (the AccountObject keeps it, since this storage is
 * rewound), then resets the object so the next request starts it restored.
 * When the undo bookmark cannot be recorded, the next start is pointed at the
 * storage as it is now instead, so nothing is rewound without a way back.
 */
export async function rewindProjectStorage(input: {
  bookmarks: RestoreBookmarks;
  timeMs: number;
  recordUndo(undoBookmark: string): Promise<void>;
  abort(reason: string): void;
}): Promise<void> {
  const bookmark = await input.bookmarks.getBookmarkForTime(input.timeMs);
  const undoBookmark = await input.bookmarks.onNextSessionRestoreBookmark(bookmark);
  await recordOrStayAt(input.bookmarks, undoBookmark, () => input.recordUndo(undoBookmark), input.abort);
  input.abort('The Project is restarting at the time it was rewound to.');
}

/**
 * Undoes a rewind with its undo bookmark: the same reset to the storage as it
 * was just before the rewind. `recordUndone` marks the rewind undone in the
 * AccountObject; when it cannot, the next start is pointed back at the
 * storage as it is now.
 */
export async function undoProjectRewind(input: {
  bookmarks: RestoreBookmarks;
  undoBookmark: string;
  recordUndone(): Promise<void>;
  abort(reason: string): void;
}): Promise<void> {
  const currentBookmark = await input.bookmarks.onNextSessionRestoreBookmark(input.undoBookmark);
  await recordOrStayAt(input.bookmarks, currentBookmark, input.recordUndone, input.abort);
  input.abort('The Project is restarting as it was before the rewind.');
}

async function recordOrStayAt(bookmarks: RestoreBookmarks, currentBookmark: string, record: () => Promise<void>, abort: (reason: string) => void): Promise<void> {
  try {
    await record();
  } catch (error) {
    await bookmarks.onNextSessionRestoreBookmark(currentBookmark);
    abort('The rewind was not recorded, so the Project restarts unchanged.');
    throw error;
  }
}

/**
 * Restore step 3 and the listing an hour later, in the restored object.
 * Finishing records every blob of the Project that no row names as released
 * (so files added after the restored time are deleted thirty days later),
 * sets the listing to run again once upload links issued before the restore
 * have expired, and sends the library summary. Finishing again does the same.
 */
export class ProjectRestore {
  readonly #kv: SyncKvStorage;
  readonly #retention: BlobRetention;
  readonly #librarySummary: LibrarySummaryReporter;
  readonly #scheduleExpiry: (atMs: number) => Promise<void>;

  constructor(input: { kv: SyncKvStorage; retention: BlobRetention; librarySummary: LibrarySummaryReporter; scheduleExpiry(atMs: number): Promise<void> }) {
    this.#kv = input.kv;
    this.#retention = input.retention;
    this.#librarySummary = input.librarySummary;
    this.#scheduleExpiry = input.scheduleExpiry;
  }

  async finish(now = Date.now()): Promise<{ released: number }> {
    const released = await this.#retention.releaseUnnamedBlobs(now);
    this.#kv.put(RELISTING_DUE_KEY, now + RESTORE_RELISTING_DELAY_MS);
    await this.#scheduleExpiry(now + RESTORE_RELISTING_DELAY_MS);
    await this.#librarySummary.reportIfChanged();
    return { released };
  }

  /** The alarm's part: the listing again, once it is due. */
  async relistIfDue(now = Date.now()): Promise<void> {
    const due = this.#kv.get<number>(RELISTING_DUE_KEY);
    if (due === undefined) return;
    if (due > now) {
      await this.#scheduleExpiry(due);
      return;
    }
    await this.#retention.releaseUnnamedBlobs(now);
    this.#kv.delete(RELISTING_DUE_KEY);
  }

  /** Sets the alarm for a listing still due, as when the object starts. */
  async scheduleRelisting(): Promise<void> {
    const due = this.#kv.get<number>(RELISTING_DUE_KEY);
    if (due !== undefined) await this.#scheduleExpiry(due);
  }
}
