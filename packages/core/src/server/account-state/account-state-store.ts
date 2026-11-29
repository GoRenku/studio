import type { StudioBrowserSession } from '../studio-coordination/browser-sessions.js';
import type { StudioEvent, StudioEventReadResult } from '../studio-coordination/events.js';
import { accountDocumentNameInvalid } from './account-state-errors.js';

/** A personal model guide, named by the SHA-256 of its route identity as lowercase hex. */
export type PersonalModelGuideDocumentName = `personalModelGuide/${string}`;

/** A provider's catalog entry Renku keeps for a route, such as a price or schema the agent recorded, named by the SHA-256 of its cache key as lowercase hex. */
export type ProviderMetadataDocumentName = `providerMetadata/${string}`;

/** The account documents with one fixed name. */
const NAMED_ACCOUNT_DOCUMENTS = [
  'renkuConfig',
  'currentProject',
  'defaultModelListSource',
  'starNote',
  'personalMediaModelLibrary',
] as const;

/** The account documents Core keeps, in both editions. */
export type AccountDocumentName = (typeof NAMED_ACCOUNT_DOCUMENTS)[number] | PersonalModelGuideDocumentName | ProviderMetadataDocumentName;

const PERSONAL_MODEL_GUIDE_PREFIX = 'personalModelGuide/';
const PROVIDER_METADATA_PREFIX = 'providerMetadata/';
const ROUTE_KEY = /^[a-f0-9]{64}$/;

/** The newest Studio events a compacted log keeps. */
export const STUDIO_EVENT_STORE_KEPT_EVENTS = 2_000;

/**
 * A log is compacted only once it holds this many events beyond the kept
 * ones, so compaction happens rarely, not on every save.
 */
export const STUDIO_EVENT_STORE_COMPACTION_SLACK = 500;

/** The document of one route's personal model guide; `routeKey` is the SHA-256 of the route identity. */
export function personalModelGuideDocumentName(routeKey: string): PersonalModelGuideDocumentName {
  if (!ROUTE_KEY.test(routeKey)) {
    throw accountDocumentNameInvalid(`${PERSONAL_MODEL_GUIDE_PREFIX}${routeKey}`);
  }
  return `${PERSONAL_MODEL_GUIDE_PREFIX}${routeKey}`;
}

/** The document of one provider catalog entry; `entryKey` is the SHA-256 of its cache key. */
export function providerMetadataDocumentName(entryKey: string): ProviderMetadataDocumentName {
  if (!ROUTE_KEY.test(entryKey)) {
    throw accountDocumentNameInvalid(`${PROVIDER_METADATA_PREFIX}${entryKey}`);
  }
  return `${PROVIDER_METADATA_PREFIX}${entryKey}`;
}

/** The name itself when it names an account document; CORE_ACCOUNT_DOCUMENT_NAME_INVALID otherwise. */
export function validateAccountDocumentName(name: string): AccountDocumentName {
  if ((NAMED_ACCOUNT_DOCUMENTS as readonly string[]).includes(name)) {
    return name as AccountDocumentName;
  }
  if (name.startsWith(PROVIDER_METADATA_PREFIX)) {
    return providerMetadataDocumentName(name.slice(PROVIDER_METADATA_PREFIX.length));
  }
  if (!name.startsWith(PERSONAL_MODEL_GUIDE_PREFIX)) {
    throw accountDocumentNameInvalid(name);
  }
  return personalModelGuideDocumentName(name.slice(PERSONAL_MODEL_GUIDE_PREFIX.length));
}

/** The entry key of a provider metadata document, or null for every other document. */
export function readProviderMetadataEntryKey(name: AccountDocumentName): string | null {
  return name.startsWith(PROVIDER_METADATA_PREFIX) ? providerMetadataDocumentName(name.slice(PROVIDER_METADATA_PREFIX.length)).slice(PROVIDER_METADATA_PREFIX.length) : null;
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
  /** Once the log has grown well past the newest events, keeps them and the older ones selectRetainedStudioEvents keeps. */
  compact(): Promise<StudioEventLogCompaction>;
  summary(): Promise<StudioEventLogSummary>;
}

/**
 * The Studio tabs the account's Studio server knows about, read-only. Each
 * session's `connection` already says whether the server still holds its
 * connection: one it no longer holds is `lost`. Only the server that holds
 * the connections writes them.
 */
export interface StudioBrowserSessions {
  list(): Promise<StudioBrowserSession[]>;
}

/**
 * The state of one Renku account that outlives a Project: named documents,
 * each a whole text replaced at once, the Studio event log and the Studio
 * tabs' presence. The local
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
  readonly studioBrowserSessions: StudioBrowserSessions;
}
