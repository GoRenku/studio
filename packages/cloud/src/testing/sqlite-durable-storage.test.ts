import { describe, expect, it } from 'vitest';
import { sqliteDurableStorage } from './sqlite-durable-storage.js';

describe('the Durable Object storage stand-in', () => {
  it('refuses the statements Durable Object SQLite refuses', () => {
    const storage = sqliteDurableStorage();
    for (const refused of ['PRAGMA user_version', 'PRAGMA user_version = 81', 'CREATE TEMP TABLE scratch (id TEXT)', 'CREATE TEMPORARY TABLE scratch (id TEXT)', 'BEGIN', 'SAVEPOINT one']) {
      expect(() => storage.sql.exec(refused)).toThrow(/SQLITE_AUTH/);
    }
    expect(storage.sql.exec('PRAGMA defer_foreign_keys = ON').rowsWritten).toBe(0);
  });

  it('answers rows through the cursor members Drizzle and the cloud code use', () => {
    const storage = sqliteDurableStorage();
    storage.sql.exec('CREATE TABLE scene (id TEXT PRIMARY KEY, position INTEGER NOT NULL, still BLOB)');
    const insert = storage.sql.exec('INSERT INTO scene VALUES (?, ?, ?), (?, ?, ?)', 'one', 1, new Uint8Array([1, 2]), 'two', 2, null);
    expect(insert.rowsWritten).toBe(2);

    expect(storage.sql.exec('SELECT id FROM scene ORDER BY position').toArray()).toEqual([{ id: 'one' }, { id: 'two' }]);
    expect([...storage.sql.exec('SELECT id, position FROM scene ORDER BY position').raw()]).toEqual([['one', 1], ['two', 2]]);
    expect([...storage.sql.exec('SELECT id FROM scene ORDER BY position')].map((row) => row.id)).toEqual(['one', 'two']);
    expect(storage.sql.exec('SELECT id FROM scene ORDER BY position').next()).toEqual({ done: false, value: { id: 'one' } });
    expect(storage.sql.exec("SELECT count(*) AS scenes FROM scene").one()).toEqual({ scenes: 2 });
    expect(() => storage.sql.exec('SELECT id FROM scene').one()).toThrow(/exactly one/);
    const still = storage.sql.exec("SELECT still FROM scene WHERE id = 'one'").one().still;
    expect(still).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(still as ArrayBuffer)]).toEqual([1, 2]);
    expect(storage.sql.databaseSize).toBeGreaterThan(0);
  });

  it('enforces foreign keys, and runs transactionSync as a real transaction that rolls back on a throw', () => {
    const storage = sqliteDurableStorage();
    storage.sql.exec('CREATE TABLE act (id TEXT PRIMARY KEY)');
    storage.sql.exec('CREATE TABLE scene (id TEXT PRIMARY KEY, act_id TEXT NOT NULL REFERENCES act (id))');
    expect(() => storage.sql.exec("INSERT INTO scene VALUES ('scene', 'missing')")).toThrow(/FOREIGN KEY/);

    expect(() => storage.transactionSync(() => {
      storage.sql.exec("INSERT INTO act VALUES ('one')");
      storage.transactionSync(() => storage.sql.exec("INSERT INTO act VALUES ('two')"));
      throw new Error('refused');
    })).toThrow('refused');
    expect(storage.sql.exec('SELECT count(*) AS acts FROM act').one().acts).toBe(0);
    expect(storage.transactionSync(() => storage.sql.exec("INSERT INTO act VALUES ('three')").rowsWritten)).toBe(1);
  });

  it('deletes everything', async () => {
    const storage = sqliteDurableStorage();
    storage.sql.exec('CREATE TABLE act (id TEXT PRIMARY KEY)');
    await storage.deleteAll();
    expect(storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray()).toEqual([]);
  });
});
