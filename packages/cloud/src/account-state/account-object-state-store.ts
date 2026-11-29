import {
  studioConnectionEventsMessage,
  validateAccountDocumentName,
  type AccountDocumentName,
  type AccountStateStore,
} from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { AccountObjectBrowserSessions } from './account-object-browser-sessions.js';
import { AccountObjectStudioEventLog } from './account-object-studio-event-log.js';
import type { StudioConnectionSockets } from './studio-connection-sockets.js';
import { accountDocumentLocation, createAccountStateTables, studioEventLogLocation } from './account-state-schema.js';

/**
 * Account state in the AccountObject's SQLite: each document one row of
 * `account_document`, replaced whole, the Studio event log in
 * `studio_event_log`, whose new events go straight to the connected tabs,
 * and the tabs' presence in `studio_browser_session`. An update reads and
 * replaces its document in one transaction, so no other write lands
 * between. The store creates its tables when they do not exist yet.
 */
export class AccountObjectStateStore implements AccountStateStore {
  readonly studioEvents: AccountObjectStudioEventLog;
  readonly studioBrowserSessions: AccountObjectBrowserSessions;
  readonly #storage: DurableSqlStorage;
  readonly #accountId: string;

  constructor(input: { storage: DurableSqlStorage; accountId: string; sockets: StudioConnectionSockets }) {
    this.#storage = input.storage;
    this.#accountId = input.accountId;
    createAccountStateTables(input.storage);
    this.studioEvents = new AccountObjectStudioEventLog(input.storage, studioEventLogLocation(input.accountId), (event, cursor) => {
      input.sockets.broadcast(studioConnectionEventsMessage({ events: [event], nextCursor: cursor, warnings: [], resetCursor: false }));
    });
    this.studioBrowserSessions = new AccountObjectBrowserSessions(input.storage, input.sockets);
  }

  async readDocument(name: AccountDocumentName): Promise<string | null> {
    return this.#read(validateAccountDocumentName(name));
  }

  async writeDocument(name: AccountDocumentName, text: string): Promise<void> {
    this.#write(validateAccountDocumentName(name), text);
  }

  async removeDocument(name: AccountDocumentName): Promise<void> {
    this.#storage.sql.exec('DELETE FROM account_document WHERE name = ?', validateAccountDocumentName(name));
  }

  async updateDocument(name: AccountDocumentName, update: (current: string | null) => string): Promise<string> {
    validateAccountDocumentName(name);
    return this.#storage.transactionSync(() => {
      const text = update(this.#read(name));
      this.#write(name, text);
      return text;
    });
  }

  /**
   * Replaces the document only while it still holds `expected` (null: it
   * does not exist yet); answers whether it did. A ProjectObject's account
   * state client updates documents this way.
   */
  async replaceDocumentIfUnchanged(name: AccountDocumentName, expected: string | null, text: string): Promise<boolean> {
    validateAccountDocumentName(name);
    return this.#storage.transactionSync(() => {
      if (this.#read(name) !== expected) {
        return false;
      }
      this.#write(name, text);
      return true;
    });
  }

  documentLocation(name: AccountDocumentName): string {
    return accountDocumentLocation(this.#accountId, validateAccountDocumentName(name));
  }

  #read(name: AccountDocumentName): string | null {
    return this.#storage.sql.exec<{ text: string }>('SELECT text FROM account_document WHERE name = ?', name).toArray()[0]?.text ?? null;
  }

  #write(name: AccountDocumentName, text: string): void {
    this.#storage.sql.exec(
      'INSERT INTO account_document (name, text, updated_ms) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET text = excluded.text, updated_ms = excluded.updated_ms',
      name, text, Date.now(),
    );
  }
}
