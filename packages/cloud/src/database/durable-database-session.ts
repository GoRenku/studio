import type { DatabaseSession } from '@gorenku/studio-core/server';
import { drizzle, type DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';

/** The part of a Durable Object's storage that its SQLite tables and Drizzle's durable-sqlite driver use. */
export type DurableSqlStorage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>;

/**
 * The Project database session of one ProjectObject. Every statement goes
 * through `storage`, whose `transactionSync` counts the transactions open
 * now, so `inTransaction()` is true while Core is inside one. `close()` does
 * nothing: the database lives as long as its object.
 */
export interface DurableDatabaseSession extends DatabaseSession {
  db: DrizzleSqliteDODatabase;
  storage: DurableSqlStorage;
}

export function openDurableDatabaseSession(input: { storage: DurableSqlStorage; databasePath: string }): DurableDatabaseSession {
  let openTransactions = 0;
  const storage: DurableSqlStorage = {
    sql: input.storage.sql,
    transactionSync<T>(closure: () => T): T {
      openTransactions += 1;
      try {
        return input.storage.transactionSync(closure);
      } finally {
        openTransactions -= 1;
      }
    },
  };
  return {
    databasePath: input.databasePath,
    // Drizzle's durable-sqlite driver uses only `sql` and `transactionSync`.
    db: drizzle(storage as DurableObjectStorage),
    storage,
    inTransaction: () => openTransactions > 0,
    close: () => {},
  };
}
