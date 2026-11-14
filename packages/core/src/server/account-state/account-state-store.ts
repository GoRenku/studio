import type { StudioEvent, StudioEventReadResult } from '../studio-coordination/events.js';
import { accountDocumentNameInvalid } from './account-state-errors.js';

/** A personal model guide, named by the SHA-256 of its route identity as lowercase hex. */
export type PersonalModelGuideDocumentName = `personalModelGuide/${string}`;

/** The account documents Core keeps, in both editions. */
export type AccountDocumentName =
  | 'renkuConfig'
  | 'currentProject'
  | 'defaultModelListSource'
  | 'starNote'
  | 'personalMediaModelLibrary'
  | PersonalModelGuideDocumentName;

const PERSONAL_MODEL_GUIDE_PREFIX = 'personalModelGuide/';
const ROUTE_KEY = /^[a-f0-9]{64}$/;

/** The document of one route's personal model guide; `routeKey` is the SHA-256 of the route identity. */
export function personalModelGuideDocumentName(routeKey: string): PersonalModelGuideDocumentName {
  if (!ROUTE_KEY.test(routeKey)) {
    throw accountDocumentNameInvalid(`${PERSONAL_MODEL_GUIDE_PREFIX}${routeKey}`);
  }
  return `${PERSONAL_MODEL_GUIDE_PREFIX}${routeKey}`;
}

/** The route key of a personal model guide document, or null for every other document. */
export function readPersonalModelGuideRouteKey(name: AccountDocumentName): string | null {
  if (!name.startsWith(PERSONAL_MODEL_GUIDE_PREFIX)) {
    return null;
  }
  const routeKey = name.slice(PERSONAL_MODEL_GUIDE_PREFIX.length);
  if (!ROUTE_KEY.test(routeKey)) {
    throw accountDocumentNameInvalid(name);
  }
  return routeKey;
}

export interface StudioEventLogCompaction {
  compacted: boolean;
  keptEvents: number;
  removedEvents: number;
}

export interface StudioEventLogSummary {
  path: string;
  exists: boolean;
  lineCount: number;
  invalidEventCount: number;
  warningCount: number;
}

/**
 * The account's log of Studio events, which Studio tabs and agent commands
 * share. Cursors are opaque: a reader passes back the `nextCursor` it was given.
 */
export interface StudioEventLog {
  append(event: StudioEvent): Promise<void>;
  /** The events after `after`, or from the start; a cursor past the end continues from the end with `resetCursor`. */
  read(input?: { after?: string }): Promise<StudioEventReadResult>;
  /** Keeps only the newest events once the log has grown well past them. */
  compact(): Promise<StudioEventLogCompaction>;
  summary(): Promise<StudioEventLogSummary>;
}

/**
 * The state of one Renku account that outlives a Project: named documents,
 * each a whole text replaced at once, and the Studio event log. The local
 * edition keeps them in this computer's Renku config and state folders; the
 * cloud edition keeps them with the signed-in account.
 */
export interface AccountStateStore {
  /** The document's text, or null before it was first written. */
  readDocument(name: AccountDocumentName): Promise<string | null>;
  /** Replaces the document whole; readers never see a partial document. */
  writeDocument(name: AccountDocumentName, text: string): Promise<void>;
  /** Removing a document that does not exist does nothing. */
  removeDocument(name: AccountDocumentName): Promise<void>;
  /**
   * Replaces the document with what `update` returns for its current text, so
   * no other write lands between the read and the replacement. A throw from
   * `update` leaves the document unchanged. Answers the new text.
   */
  updateDocument(name: AccountDocumentName, update: (current: string | null) => string): Promise<string>;
  /** Where the document lives, for answers and messages that show it; never used to reach it. */
  documentLocation(name: AccountDocumentName): string;
  readonly studioEvents: StudioEventLog;
}
