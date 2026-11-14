import {
  validateAccountDocumentName,
  type AccountDocumentName,
  type AccountStateStore,
  type StudioEventLog,
} from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import { AccountObjectStudioEventLog } from './account-object-studio-event-log.js';
import { accountDocumentLocation, createAccountStateTables, studioEventLogLocation } from './account-state-schema.js';

/**
 * Account state in the AccountObject's SQLite: each document one row of
 * `account_document`, replaced whole, and the Studio event log in
 * `studio_event`. An update reads and replaces its document in one
 * transaction, so no other write lands between. The store creates its
 * tables when they do not exist yet.
 */
export class AccountObjectStateStore implements AccountStateStore {
  readonly studioEvents: StudioEventLog;
  readonly #storage: DurableSqlStorage;
  readonly #accountId: string;

  constructor(input: { storage: DurableSqlStorage; accountId: string }) {
    this.#storage = input.storage;
    this.#accountId = input.accountId;
    createAccountStateTables(input.storage);
    this.studioEvents = new AccountObjectStudioEventLog(input.storage, studioEventLogLocation(input.accountId));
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
