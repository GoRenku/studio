import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import {
  STUDIO_EVENT_STORE_COMPACTION_SLACK,
  STUDIO_EVENT_STORE_KEPT_EVENTS,
  formatStudioEventCursor,
  parseStudioEventCursor,
  selectRetainedStudioEvents,
  studioCoordinationWarning,
  validateStudioEvent,
  type StudioEvent,
  type StudioEventLog,
  type StudioEventLogCompaction,
  type StudioEventLogSummary,
  type StudioEventReadResult,
} from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';

type StoredEventRow = { sequence: number; event_json: string };

interface InvalidStoredEvent {
  sequence: number;
  eventType?: string;
  reason: string;
}

/** The stored event, or why it no longer passes validation. */
function readStoredEvent(row: StoredEventRow): { event: StudioEvent } | { invalid: InvalidStoredEvent } {
  let value: unknown;
  try {
    value = JSON.parse(row.event_json);
    return { event: validateStudioEvent(value) };
  } catch (error) {
    const type = (value as { type?: unknown } | undefined)?.type;
    return {
      invalid: {
        sequence: row.sequence,
        eventType: typeof type === 'string' ? type : undefined,
        reason: error instanceof Error ? error.message : 'Invalid Studio event.',
      },
    };
  }
}

function invalidEventWarnings(invalid: InvalidStoredEvent[]): DiagnosticIssue[] {
  if (invalid.length === 0) {
    return [];
  }
  const samples = invalid
    .slice(0, 3)
    .map((entry) => `${entry.sequence}${entry.eventType ? ` ${entry.eventType}` : ''} (${entry.reason})`)
    .join('; ');
  return [
    studioCoordinationWarning(
      'STUDIO_COORDINATION007',
      `Skipped ${invalid.length} invalid historical Studio coordination event${invalid.length === 1 ? '' : 's'}.`,
      ['events'],
      `Sample invalid events by sequence: ${samples}. Continue with later valid events.`
    ),
  ];
}

/**
 * The account's Studio event log as rows of the AccountObject's
 * `studio_event_log` table. A cursor is the sequence of the last event read, so
 * it stays valid when compaction removes older events; a cursor past the
 * newest event continues from the end with `resetCursor`. The cloud edition
 * has no Studio start to compact at, so an append that takes the log past
 * the kept events and their slack compacts it.
 */
export class AccountObjectStudioEventLog implements StudioEventLog {
  readonly #storage: DurableSqlStorage;
  readonly #location: string;
  /** The events the table holds: counted at the first append, then kept up to date by this object, the table's only writer. */
  #heldEvents: number | undefined;
  /** The held event count past which an append compacts the log. */
  #compactAfter = STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;

  readonly #onAppended: (event: StudioEvent, cursor: string) => void;

  /** `onAppended` hears each event as it is written, with the cursor that follows it, to push it to the connected tabs. */
  constructor(storage: DurableSqlStorage, location: string, onAppended: (event: StudioEvent, cursor: string) => void) {
    this.#storage = storage;
    this.#location = location;
    this.#onAppended = onAppended;
  }

  async append(event: StudioEvent): Promise<void> {
    validateStudioEvent(event);
    const { sequence } = this.#storage.sql
      .exec<{ sequence: number }>('INSERT INTO studio_event_log (event_json, created_ms) VALUES (?, ?) RETURNING sequence', JSON.stringify(event), Date.now())
      .one();
    this.#onAppended(event, formatStudioEventCursor(Number(sequence)));
    this.#heldEvents = this.#heldEvents === undefined ? this.#eventCount() : this.#heldEvents + 1;
    if (this.#heldEvents > this.#compactAfter) {
      await this.compact();
    }
  }

  async read(input: { after?: string } = {}): Promise<StudioEventReadResult> {
    const after = parseStudioEventCursor(input.after);
    const newest = this.#newestSequence();
    if (after > newest) {
      return { events: [], nextCursor: formatStudioEventCursor(newest), warnings: [], resetCursor: true };
    }
    const rows = this.#storage.sql
      .exec<StoredEventRow>('SELECT sequence, event_json FROM studio_event_log WHERE sequence > ? ORDER BY sequence', after)
      .toArray();
    const events: StudioEvent[] = [];
    const invalid: InvalidStoredEvent[] = [];
    for (const stored of rows.map(readStoredEvent)) {
      if ('event' in stored) events.push(stored.event);
      else invalid.push(stored.invalid);
    }
    return {
      events,
      nextCursor: formatStudioEventCursor(rows.at(-1)?.sequence ?? after),
      warnings: invalidEventWarnings(invalid),
      resetCursor: false,
    };
  }

  /**
   * Once the log holds well more than the newest events, keeps them and the
   * older ones Studio current still reads (selectRetainedStudioEvents);
   * cursors stay valid. Older events it keeps do not count toward the next
   * compaction, which waits for as many new events as this one did.
   */
  async compact(): Promise<StudioEventLogCompaction> {
    const compaction = this.#storage.transactionSync(() => this.#compactNow());
    this.#heldEvents = compaction.keptEvents;
    this.#compactAfter = compaction.compacted
      ? Math.max(STUDIO_EVENT_STORE_KEPT_EVENTS, compaction.keptEvents) + STUDIO_EVENT_STORE_COMPACTION_SLACK
      : STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK;
    return compaction;
  }

  #compactNow(): StudioEventLogCompaction {
    const eventCount = this.#eventCount();
    if (eventCount <= STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK) {
      return { compacted: false, keptEvents: eventCount, removedEvents: 0 };
    }
    const rows = this.#storage.sql.exec<StoredEventRow>('SELECT sequence, event_json FROM studio_event_log ORDER BY sequence').toArray();
    const entries = rows.map((row) => {
      const stored = readStoredEvent(row);
      return 'event' in stored ? stored.event : null;
    });
    const retained = selectRetainedStudioEvents(entries);
    // Deletes each run of removed rows between kept ones with one statement.
    let runStart: number | undefined;
    rows.forEach((row, index) => {
      if (!retained.has(index)) {
        runStart ??= row.sequence;
        return;
      }
      if (runStart !== undefined) {
        this.#storage.sql.exec('DELETE FROM studio_event_log WHERE sequence BETWEEN ? AND ?', runStart, rows[index - 1]!.sequence);
        runStart = undefined;
      }
    });
    const removedEvents = rows.length - retained.size;
    return { compacted: removedEvents > 0, keptEvents: retained.size, removedEvents };
  }

  async summary(): Promise<StudioEventLogSummary> {
    const rows = this.#storage.sql.exec<StoredEventRow>('SELECT sequence, event_json FROM studio_event_log').toArray();
    const invalidEventCount = rows.map(readStoredEvent).filter((stored) => 'invalid' in stored).length;
    return {
      path: this.#location,
      exists: rows.length > 0,
      lineCount: rows.length,
      invalidEventCount,
      warningCount: invalidEventCount > 0 ? 1 : 0,
    };
  }

  #newestSequence(): number {
    return Number(this.#storage.sql.exec<{ newest: number }>('SELECT coalesce(max(sequence), 0) AS newest FROM studio_event_log').one().newest);
  }

  #eventCount(): number {
    return Number(this.#storage.sql.exec<{ events: number }>('SELECT count(*) AS events FROM studio_event_log').one().events);
  }
}
