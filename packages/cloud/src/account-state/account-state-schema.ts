import type { AccountDocumentName } from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';

/** The account state in an AccountObject's SQLite: named documents, the Studio event log and the Studio tabs' presence. */
const ACCOUNT_STATE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS account_document (
    name TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    updated_ms INTEGER NOT NULL
  )`,
  // One-way cleanup for plan 0264: the log before it also held tab presence,
  // which now lives in studio_browser_session; Studio starts from an empty log.
  `DROP TABLE IF EXISTS studio_event`,
  `CREATE TABLE IF NOT EXISTS studio_event_log (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    event_json TEXT NOT NULL,
    created_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS studio_browser_session (
    browser_session_id TEXT PRIMARY KEY,
    session_json TEXT NOT NULL,
    updated_ms INTEGER NOT NULL
  )`,
];

/** Creates the account state tables that do not exist yet. */
export function createAccountStateTables(storage: DurableSqlStorage): void {
  storage.transactionSync(() => {
    for (const statement of ACCOUNT_STATE_STATEMENTS) {
      storage.sql.exec(statement);
    }
  });
}

/** Where an account document lives, for answers and messages that show it. */
export function accountDocumentLocation(accountId: string, name: AccountDocumentName): string {
  return `durable-object://${accountId}/account_document/${name}`;
}

/** Where the account's Studio event log lives, for answers that show it. */
export function studioEventLogLocation(accountId: string): string {
  return `durable-object://${accountId}/studio_event_log`;
}
