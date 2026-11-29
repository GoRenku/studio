import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRenkuStateDir, type RenkuConfigPathOptions } from '../config/index.js';
import { studioCoordinationWarning, StudioCoordinationError } from '../studio-coordination/errors.js';
import { formatStudioEventCursor, parseStudioEventCursor } from '../studio-coordination/event-cursors.js';
import { selectRetainedStudioEvents } from '../studio-coordination/event-retention.js';
import { validateStudioEvent } from '../studio-coordination/event-validation.js';
import type { StudioEvent, StudioEventReadResult } from '../studio-coordination/events.js';
import {
  STUDIO_EVENT_STORE_COMPACTION_SLACK,
  STUDIO_EVENT_STORE_KEPT_EVENTS,
  type StudioEventLog,
  type StudioEventLogCompaction,
  type StudioEventLogSummary,
} from './account-state-store.js';

export const STUDIO_EVENTS_FILE_NAME = 'studio-event-log.jsonl' as const;

/** Another process appending while a compaction runs makes it start again, at most this often. */
const STUDIO_EVENT_STORE_COMPACTION_ATTEMPTS = 3;

/** One queue for the whole process, whichever account an append or compaction is for. */
let appendQueue = Promise.resolve();

export function resolveStudioEventStorePath(options: RenkuConfigPathOptions = {}): string {
  return path.join(resolveRenkuStateDir(options), STUDIO_EVENTS_FILE_NAME);
}

/**
 * One-way cleanup for plan 0264: the log before it (`studio-events.jsonl`)
 * also held tab presence, which now lives with the Studio server. Studio
 * starts from an empty log in the new file instead of reading it.
 */
export async function removeStudioEventLogBeforeConnections(options: RenkuConfigPathOptions = {}): Promise<void> {
  await fs.rm(path.join(resolveRenkuStateDir(options), 'studio-events.jsonl'), { force: true });
}

/**
 * The Studio event log as one JSON line per event in this computer's Renku
 * state folder. Cursors are byte offsets into the file.
 */
export class LocalStudioEventLog implements StudioEventLog {
  constructor(private readonly options: RenkuConfigPathOptions) {}

  async append(event: StudioEvent): Promise<void> {
    validateStudioEvent(event);
    appendQueue = appendQueue.catch(() => undefined).then(() => appendNow(event, this.options));
    return appendQueue;
  }

  /**
   * Keeps the newest events and the older ones Studio current still reads
   * (selectRetainedStudioEvents), rewriting the store atomically: the kept
   * lines go to a file beside it, which replaces it by rename. Appends in this
   * process wait for it; when another process appends meanwhile, the
   * compaction starts again from the grown store. Readers holding a cursor
   * past the new end continue from it (`resetCursor`).
   */
  async compact(): Promise<StudioEventLogCompaction> {
    const compaction = appendQueue.catch(() => undefined).then(() => compactNow(this.options));
    appendQueue = compaction.then(() => undefined);
    return compaction;
  }

  async read(input: { after?: string } = {}): Promise<StudioEventReadResult> {
    return await readEvents(input.after, this.options);
  }

  async summary(): Promise<StudioEventLogSummary> {
    return await readSummary(this.options);
  }
}

async function readEvents(
  after: string | undefined,
  options: RenkuConfigPathOptions
): Promise<StudioEventReadResult> {
  const offset = parseStudioEventCursor(after);
  const eventStorePath = resolveStudioEventStorePath(options);
  let fileHandle: fs.FileHandle | null = null;
  try {
    fileHandle = await fs.open(eventStorePath, 'r');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return offset > 0
        ? resetCursorAt(0)
        : { events: [], nextCursor: '0', warnings: [], resetCursor: false };
    }
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION006',
      `Unable to open Studio coordination event store at ${eventStorePath}.`,
      { suggestion: 'Check that the Renku config directory is readable.' }
    );
  }

  try {
    const stats = await fileHandle.stat();
    if (offset > stats.size) {
      return resetCursorAt(stats.size);
    }
    const buffer = Buffer.alloc(stats.size - offset);
    await fileHandle.read(buffer, 0, buffer.length, offset);
    return parseEventLines(buffer.toString('utf8'), offset);
  } finally {
    await fileHandle.close();
  }
}

async function readSummary(
  options: RenkuConfigPathOptions
): Promise<StudioEventLogSummary> {
  const eventStorePath = resolveStudioEventStorePath(options);
  let contents: string;
  try {
    contents = await fs.readFile(eventStorePath, 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return {
        path: eventStorePath,
        exists: false,
        lineCount: 0,
        invalidEventCount: 0,
        warningCount: 0,
      };
    }
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION006',
      `Unable to open Studio coordination event store at ${eventStorePath}.`,
      { suggestion: 'Check that the Renku config directory is readable.' }
    );
  }

  const lineCount = countCompleteEventLines(contents);
  const invalidEventCount = collectInvalidEventLineSummaries(contents).length;
  return {
    path: eventStorePath,
    exists: true,
    lineCount,
    invalidEventCount,
    warningCount: invalidEventCount > 0 ? 1 : 0,
  };
}

async function appendNow(
  event: StudioEvent,
  options: RenkuConfigPathOptions
): Promise<void> {
  const eventStorePath = resolveStudioEventStorePath(options);
  let fileHandle: fs.FileHandle | null = null;
  try {
    await fs.mkdir(path.dirname(eventStorePath), { recursive: true });
    fileHandle = await fs.open(eventStorePath, 'a');
    await fileHandle.write(`${JSON.stringify(event)}\n`);
  } catch (error) {
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION001',
      `Unable to append Studio coordination event at ${eventStorePath}: ${formatFileSystemCause(error)}.`,
      {
        suggestion:
          'Check that the Renku config directory exists, is a directory, and is writable by this process.',
      }
    );
  } finally {
    if (fileHandle) {
      await fileHandle.close();
    }
  }
}

async function compactNow(options: RenkuConfigPathOptions): Promise<StudioEventLogCompaction> {
  const eventStorePath = resolveStudioEventStorePath(options);
  for (let attempt = 0; attempt < STUDIO_EVENT_STORE_COMPACTION_ATTEMPTS; attempt += 1) {
    const contents = await readEventStoreBytes(eventStorePath);
    if (!contents) {
      return { compacted: false, keptEvents: 0, removedEvents: 0 };
    }
    const lines = contents.toString('utf8').split('\n');
    const eventCount = lines.length - 1;
    if (eventCount <= STUDIO_EVENT_STORE_KEPT_EVENTS + STUDIO_EVENT_STORE_COMPACTION_SLACK) {
      return { compacted: false, keptEvents: eventCount, removedEvents: 0 };
    }
    // The last element is the text after the final newline: empty, or a line still being written.
    const eventLines = lines.slice(0, eventCount);
    const retained = selectRetainedStudioEvents(eventLines.map(readEventLine));
    const kept = [...eventLines.filter((_, index) => retained.has(index)), lines[eventCount]].join('\n');
    if (await replaceEventStoreIfUnchanged(eventStorePath, contents.length, kept)) {
      return {
        compacted: true,
        keptEvents: retained.size,
        removedEvents: eventCount - retained.size,
      };
    }
  }
  throw new StudioCoordinationError(
    'STUDIO_COORDINATION044',
    `Studio coordination event store at ${eventStorePath} kept changing while it was compacted.`,
    { suggestion: 'Compact the event store again when Studio and renku commands are idle.' }
  );
}

async function readEventStoreBytes(eventStorePath: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(eventStorePath);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return null;
    }
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION006',
      `Unable to open Studio coordination event store at ${eventStorePath}.`,
      { suggestion: 'Check that the Renku config directory is readable.' }
    );
  }
}

/** Writes the compacted store beside the live one and renames it over, unless the live store grew since it was read. */
async function replaceEventStoreIfUnchanged(
  eventStorePath: string,
  readSize: number,
  compacted: string
): Promise<boolean> {
  const staging = `${eventStorePath}.${crypto.randomUUID()}.writing`;
  try {
    await fs.writeFile(staging, compacted);
    if ((await fs.stat(eventStorePath)).size !== readSize) {
      return false;
    }
    await fs.rename(staging, eventStorePath);
    return true;
  } catch (error) {
    throw new StudioCoordinationError(
      'STUDIO_COORDINATION044',
      `Unable to compact Studio coordination event store at ${eventStorePath}: ${formatFileSystemCause(error)}.`,
      { suggestion: 'Check that the Renku state directory is writable by this process.' }
    );
  } finally {
    await fs.rm(staging, { force: true });
  }
}

/**
 * A cursor past the end of the store belongs to a store that has since been
 * replaced, for example restored from an earlier save after a restart. The
 * reader continues from the store's end instead of failing on every poll.
 */
function resetCursorAt(end: number): StudioEventReadResult {
  return {
    events: [],
    nextCursor: formatStudioEventCursor(end),
    warnings: [],
    resetCursor: true,
  };
}

function parseEventLines(contents: string, offset: number): StudioEventReadResult {
  const events: StudioEvent[] = [];
  const invalidLines: InvalidStudioEventLine[] = [];
  let cursor = offset;
  const lines = contents.split('\n');
  const completeLineCount = countCompleteEventLines(contents);

  for (let index = 0; index < completeLineCount; index += 1) {
    const line = lines[index] ?? '';
    cursor += Buffer.byteLength(line, 'utf8') + 1;
    if (!line.trim()) {
      continue;
    }
    try {
      events.push(validateStudioEvent(JSON.parse(line)));
    } catch (error) {
      invalidLines.push(invalidStudioEventLine(line, index, error));
    }
  }

  return {
    events,
    nextCursor: formatStudioEventCursor(cursor),
    warnings: summarizeInvalidEventLines(invalidLines),
    resetCursor: false,
  };
}

interface InvalidStudioEventLine {
  lineNumber: number;
  eventType?: string;
  reason: string;
}

/** The event a stored line holds, or null for a blank line or one that no longer passes validation. */
function readEventLine(line: string): StudioEvent | null {
  if (!line.trim()) {
    return null;
  }
  try {
    return validateStudioEvent(JSON.parse(line));
  } catch {
    return null;
  }
}

function countCompleteEventLines(contents: string): number {
  return Math.max(0, contents.split('\n').length - 1);
}

function collectInvalidEventLineSummaries(
  contents: string
): InvalidStudioEventLine[] {
  const invalidLines: InvalidStudioEventLine[] = [];
  const lines = contents.split('\n');
  const completeLineCount = countCompleteEventLines(contents);

  for (let index = 0; index < completeLineCount; index += 1) {
    const line = lines[index] ?? '';
    if (!line.trim()) {
      continue;
    }
    try {
      validateStudioEvent(JSON.parse(line));
    } catch (error) {
      invalidLines.push(invalidStudioEventLine(line, index, error));
    }
  }

  return invalidLines;
}

function invalidStudioEventLine(
  line: string,
  index: number,
  error: unknown
): InvalidStudioEventLine {
  return {
    lineNumber: index + 1,
    eventType: readEventType(line),
    reason: error instanceof Error ? error.message : 'Invalid Studio event.',
  };
}

function summarizeInvalidEventLines(
  invalidLines: InvalidStudioEventLine[]
): StudioEventReadResult['warnings'] {
  if (invalidLines.length === 0) {
    return [];
  }
  const samples = invalidLines.slice(0, 3).map(formatInvalidLineSample).join('; ');
  return [
    studioCoordinationWarning(
      'STUDIO_COORDINATION007',
      `Skipped ${invalidLines.length} invalid historical Studio coordination event line${invalidLines.length === 1 ? '' : 's'}.`,
      ['events'],
      `Sample invalid lines: ${samples}. Continue with later valid events and inspect the local event store if this repeats.`
    ),
  ];
}

function formatInvalidLineSample(line: InvalidStudioEventLine): string {
  const eventType = line.eventType ? ` ${line.eventType}` : '';
  return `${line.lineNumber}${eventType} (${line.reason})`;
}

function readEventType(line: string): string | undefined {
  try {
    const value = JSON.parse(line) as { type?: unknown };
    return typeof value.type === 'string' ? value.type : undefined;
  } catch {
    return undefined;
  }
}

interface NodeError extends Error {
  code?: string;
}

function isNodeError(error: unknown): error is NodeError {
  return error instanceof Error && 'code' in error;
}

function formatFileSystemCause(error: unknown): string {
  if (isNodeError(error)) {
    const code = typeof error.code === 'string' ? `${error.code}: ` : '';
    return `${code}${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
