import type { CodexServerEditionParts } from '@gorenku/studio-cli/codex-server-composition';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** Codex's panel state contract, which this storage implements. */
type PanelStateStorage = CodexServerEditionParts['panelState'];
type PanelRecordLifetime = Parameters<PanelStateStorage['records']>[1];

/** The same record ids the local panel state accepts. */
const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/;
const RECORD_PREFIX = 'panel-record/';
const EXPIRY_PREFIX = 'panel-expiry/';

function recordKey(kind: string, id: string): string {
  return `${RECORD_PREFIX}${kind}/${id}`;
}

function expiryKey(kind: string, id: string): string {
  return `${EXPIRY_PREFIX}${kind}/${id}`;
}

/**
 * The Codex panel and review records of one Project, in its ProjectObject's
 * synchronous key-value storage. Values are structured clones, so Maps and
 * Sets survive. As on a person's computer, every read or write counts as use
 * and a record lasts the lifetime the panel code gives it (a day) after its
 * last use: each use records when the record expires, and an expired record
 * reads as missing and is removed. The ProjectObject's alarm sweeps the rest
 * when the first is due, on the schedule it keeps for deleting old uploads.
 */
export class DurablePanelState implements PanelStateStorage {
  readonly #kv: SyncKvStorage;
  readonly #now: () => number;
  #earliestExpiryMs: number | null = null;

  constructor(input: { kv: SyncKvStorage; now?: () => number }) {
    this.#kv = input.kv;
    this.#now = input.now ?? Date.now;
  }

  records<TRecord>(kind: string, lifetime: PanelRecordLifetime): { read(id: string): TRecord | undefined; write(id: string, record: TRecord): void } {
    return {
      read: (id) => this.#read<TRecord>(kind, id, lifetime),
      write: (id, record) => this.#write(kind, id, record, lifetime),
    };
  }

  /** The earliest expiry of the records used since the last call, so the alarm is set no later; null when none was used. */
  takeExpiryDue(): number | null {
    const earliest = this.#earliestExpiryMs;
    this.#earliestExpiryMs = null;
    return earliest;
  }

  /** Removes every expired record; answers when the next one expires, or null when no record is left. */
  sweepExpired(): number | null {
    const now = this.#now();
    let next: number | null = null;
    // Read the whole listing before deleting from it.
    for (const [key, expiresMs] of [...this.#kv.list<number>({ prefix: EXPIRY_PREFIX })]) {
      if (expiresMs >= now) {
        next = next === null ? expiresMs : Math.min(next, expiresMs);
        continue;
      }
      this.#kv.delete(key);
      this.#kv.delete(`${RECORD_PREFIX}${key.slice(EXPIRY_PREFIX.length)}`);
    }
    return next;
  }

  #read<TRecord>(kind: string, id: string, lifetime: PanelRecordLifetime): TRecord | undefined {
    if (!RECORD_ID.test(id)) return undefined;
    const expiresMs = this.#kv.get<number>(expiryKey(kind, id));
    if (expiresMs === undefined) return undefined;
    const now = this.#now();
    if (expiresMs < now) {
      this.#kv.delete(expiryKey(kind, id));
      this.#kv.delete(recordKey(kind, id));
      return undefined;
    }
    const record = this.#kv.get<TRecord>(recordKey(kind, id));
    if (record !== undefined) this.#used(kind, id, now + lifetime.afterLastUseMs);
    return record;
  }

  #write(kind: string, id: string, record: unknown, lifetime: PanelRecordLifetime): void {
    if (!RECORD_ID.test(id)) {
      throw new StructuredError({ code: 'CLOUD_PANEL_RECORD_ID_INVALID', message: `A panel record id must be 1 to 128 letters, digits, - or _; ${JSON.stringify(id)} is not.` });
    }
    this.#kv.put(recordKey(kind, id), record);
    this.#used(kind, id, this.#now() + lifetime.afterLastUseMs);
  }

  #used(kind: string, id: string, expiresMs: number): void {
    this.#kv.put(expiryKey(kind, id), expiresMs);
    this.#earliestExpiryMs = this.#earliestExpiryMs === null ? expiresMs : Math.min(this.#earliestExpiryMs, expiresMs);
  }
}
