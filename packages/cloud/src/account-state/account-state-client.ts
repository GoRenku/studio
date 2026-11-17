import { StructuredError } from '@gorenku/studio-diagnostics';
import type {
  AccountDocumentName,
  AccountStateStore,
  StudioBrowserSession,
  StudioBrowserSessions,
  StudioEvent,
  StudioEventLog,
  StudioEventLogCompaction,
  StudioEventLogSummary,
  StudioEventReadResult,
} from '@gorenku/studio-core/server';
import { accountDocumentLocation } from './account-state-schema.js';

/**
 * The calls a ProjectObject makes on its account's AccountObject for account
 * state. The AccountObject answers them from its AccountObjectStateStore.
 */
export interface AccountStateRpc {
  readDocument(name: AccountDocumentName): Promise<string | null>;
  writeDocument(name: AccountDocumentName, text: string): Promise<void>;
  removeDocument(name: AccountDocumentName): Promise<void>;
  /** Replaces the document only while it still holds `expected` (null: absent); answers whether it did. */
  replaceDocumentIfUnchanged(name: AccountDocumentName, expected: string | null, text: string): Promise<boolean>;
  appendStudioEvent(event: StudioEvent): Promise<void>;
  readStudioEvents(input: { after?: string }): Promise<StudioEventReadResult>;
  compactStudioEvents(): Promise<StudioEventLogCompaction>;
  summarizeStudioEvents(): Promise<StudioEventLogSummary>;
  listStudioBrowserSessions(): Promise<StudioBrowserSession[]>;
}

/** Reads before giving up when other writes keep landing between an update's read and its write. */
const DOCUMENT_UPDATE_ATTEMPTS = 3;

function accountDocumentKeptChanging(location: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_ACCOUNT_DOCUMENT_CONTENDED',
    message: `${location} kept changing while it was updated.`,
    suggestion: 'Try again in a moment.',
  });
}

class AccountStateClientEventLog implements StudioEventLog {
  readonly #rpc: AccountStateRpc;

  constructor(rpc: AccountStateRpc) {
    this.#rpc = rpc;
  }

  async append(event: StudioEvent): Promise<void> {
    await this.#rpc.appendStudioEvent(event);
  }

  async read(input: { after?: string } = {}): Promise<StudioEventReadResult> {
    return await this.#rpc.readStudioEvents(input);
  }

  async compact(): Promise<StudioEventLogCompaction> {
    return await this.#rpc.compactStudioEvents();
  }

  async summary(): Promise<StudioEventLogSummary> {
    return await this.#rpc.summarizeStudioEvents();
  }
}

/**
 * Account state for Core running in a ProjectObject: every call goes to the
 * account's AccountObject. An update cannot send its callback there, so it
 * reads the document, runs the callback here, and writes the result only if
 * the document is unchanged, reading again when another write landed first.
 */
export class AccountStateClient implements AccountStateStore {
  readonly studioEvents: StudioEventLog;
  readonly studioBrowserSessions: StudioBrowserSessions;
  readonly #rpc: AccountStateRpc;
  readonly #accountId: string;

  constructor(input: { rpc: AccountStateRpc; accountId: string }) {
    this.#rpc = input.rpc;
    this.#accountId = input.accountId;
    this.studioEvents = new AccountStateClientEventLog(input.rpc);
    this.studioBrowserSessions = { list: async () => await input.rpc.listStudioBrowserSessions() };
  }

  async readDocument(name: AccountDocumentName): Promise<string | null> {
    return await this.#rpc.readDocument(name);
  }

  async writeDocument(name: AccountDocumentName, text: string): Promise<void> {
    await this.#rpc.writeDocument(name, text);
  }

  async removeDocument(name: AccountDocumentName): Promise<void> {
    await this.#rpc.removeDocument(name);
  }

  async updateDocument(name: AccountDocumentName, update: (current: string | null) => string): Promise<string> {
    for (let attempt = 0; attempt < DOCUMENT_UPDATE_ATTEMPTS; attempt += 1) {
      const current = await this.#rpc.readDocument(name);
      const text = update(current);
      if (await this.#rpc.replaceDocumentIfUnchanged(name, current, text)) {
        return text;
      }
    }
    throw accountDocumentKeptChanging(this.documentLocation(name));
  }

  documentLocation(name: AccountDocumentName): string {
    return accountDocumentLocation(this.#accountId, name);
  }
}
