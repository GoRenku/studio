// Node test stand-in for a SQLite-backed Durable Object's storage: the `sql`,
// `transactionSync`, `kv` and `deleteAll` the cloud code uses, over an
// in-memory better-sqlite3 database and a key-value map. Like Durable Object
// SQLite it enforces foreign keys and refuses the statements the platform
// refuses, so a test fails on SQL the cloud would refuse. It runs one
// statement per `exec`. Key-value values are kept serialized, as the platform
// keeps them, so a read returns a structured clone of what was written.
// `snapshot` and `restore` stand in for the platform's point-in-time restore,
// which local workerd does not have: a snapshot holds the database, the
// key-value storage and the alarm.
import v8 from 'node:v8';
import Database from 'better-sqlite3';

/** What Durable Object SQLite refuses, as measured on Cloudflare or documented by it. */
const REFUSED_STATEMENTS: { pattern: RegExp; statement: string }[] = [
  { pattern: /\bPRAGMA\s+(?:\w+\.)?user_version\b/i, statement: 'PRAGMA user_version' },
  { pattern: /\bCREATE\s+TEMP(?:ORARY)?\s+TABLE\b/i, statement: 'CREATE TEMP TABLE' },
  { pattern: /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i, statement: 'a transaction statement (use transactionSync)' },
];

type StoredValue = ArrayBuffer | string | number | null;

/** A cursor over rows already read, with the members of SqlStorageCursor. */
class SqliteCursor {
  readonly columnNames: string[];
  readonly rowsWritten: number;
  readonly #rows: StoredValue[][];
  #position = 0;

  constructor(columnNames: string[], rows: StoredValue[][], rowsWritten: number) {
    this.columnNames = columnNames;
    this.#rows = rows;
    this.rowsWritten = rowsWritten;
  }

  get rowsRead(): number {
    return this.#position;
  }

  next(): IteratorResult<Record<string, StoredValue>, undefined> {
    const row = this.#takeRow();
    return row ? { done: false, value: this.#record(row) } : { done: true, value: undefined };
  }

  toArray(): Record<string, StoredValue>[] {
    return this.#takeRemaining().map((row) => this.#record(row));
  }

  one(): Record<string, StoredValue> {
    const rows = this.toArray();
    if (rows.length !== 1) {
      throw new Error(`Expected exactly one result from SQL query, but got ${rows.length === 0 ? 'no results' : 'multiple results'}.`);
    }
    return rows[0]!;
  }

  raw(): IterableIterator<StoredValue[]> & { toArray(): StoredValue[][] } {
    const remaining = this.#takeRemaining();
    const iterator = remaining.values();
    return Object.assign(iterator, { toArray: () => [...iterator] });
  }

  [Symbol.iterator](): IterableIterator<Record<string, StoredValue>> {
    return this.toArray().values();
  }

  #takeRow(): StoredValue[] | undefined {
    const row = this.#rows[this.#position];
    if (row) this.#position += 1;
    return row;
  }

  #takeRemaining(): StoredValue[][] {
    const remaining = this.#rows.slice(this.#position);
    this.#position = this.#rows.length;
    return remaining;
  }

  #record(row: StoredValue[]): Record<string, StoredValue> {
    return Object.fromEntries(this.columnNames.map((name, index) => [name, row[index] ?? null]));
  }
}

function openDatabase(): Database.Database {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  return database;
}

function refuseUnsupported(query: string): void {
  const refused = REFUSED_STATEMENTS.find(({ pattern }) => pattern.test(query));
  if (refused) {
    throw new Error(`not authorized: SQLITE_AUTH (Durable Object SQLite refuses ${refused.statement})`);
  }
}

function toBinding(value: unknown): unknown {
  if (value instanceof ArrayBuffer) return Buffer.from(new Uint8Array(value));
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return value;
}

function toStoredValue(value: unknown): StoredValue {
  if (Buffer.isBuffer(value)) return new Uint8Array(value).slice().buffer;
  return value as StoredValue;
}

function execute(database: Database.Database, query: string, bindings: unknown[]): SqliteCursor {
  refuseUnsupported(query);
  const statement = database.prepare(query);
  const values = bindings.map(toBinding);
  if (!statement.reader) {
    return new SqliteCursor([], [], statement.run(...values).changes);
  }
  const columnNames = statement.columns().map((column) => column.name);
  const rows = (statement.raw(true).all(...values) as unknown[][]).map((row) => row.map(toStoredValue));
  return new SqliteCursor(columnNames, rows, 0);
}

/** The synchronous key-value storage, with the `get`, `put`, `delete` and prefix `list` the cloud code uses. */
function keyValueStorage(values: Map<string, Buffer>): SyncKvStorage {
  return {
    get: <T>(key: string) => (values.has(key) ? v8.deserialize(values.get(key)!) as T : undefined),
    put: <T>(key: string, value: T) => void values.set(key, v8.serialize(value)),
    delete: (key: string) => values.delete(key),
    list: <T>(options: SyncKvListOptions = {}) => [...values.keys()]
      .filter((key) => key.startsWith(options.prefix ?? ''))
      .sort()
      .map((key): [string, T] => [key, v8.deserialize(values.get(key)!) as T]),
  };
}

/** The storage as it was at one moment, for the restore stand-in. */
export interface StorageSnapshot {
  database: Buffer;
  values: Map<string, Buffer>;
  alarm: number | null;
}

/** The storage stand-in with what tests use beyond the platform's own members. */
export type TestDurableStorage = DurableObjectStorage & {
  snapshot(): StorageSnapshot;
  restore(snapshot: StorageSnapshot): void;
};

/** A fresh, empty Durable Object storage stand-in. */
export function sqliteDurableStorage(): TestDurableStorage {
  let database = openDatabase();
  const values = new Map<string, Buffer>();
  let alarm: number | null = null;
  const sql = {
    exec: (query: string, ...bindings: unknown[]) => execute(database, query, bindings),
    get databaseSize(): number {
      return Number(database.pragma('page_count', { simple: true })) * Number(database.pragma('page_size', { simple: true }));
    },
  };
  return {
    sql,
    // A real SQLite transaction: nested calls become savepoints; a throw rolls back and is rethrown.
    transactionSync: <T>(closure: () => T): T => database.transaction(closure)(),
    kv: keyValueStorage(values),
    deleteAll: async (): Promise<void> => {
      database.close();
      database = openDatabase();
      values.clear();
    },
    getAlarm: async () => alarm,
    setAlarm: async (at: number | Date) => void (alarm = Number(at)),
    deleteAlarm: async () => void (alarm = null),
    snapshot: (): StorageSnapshot => ({ database: database.serialize(), values: new Map(values), alarm }),
    restore: (snapshot: StorageSnapshot): void => {
      database.close();
      database = new Database(snapshot.database);
      database.pragma('foreign_keys = ON');
      values.clear();
      for (const [key, value] of snapshot.values) values.set(key, value);
      alarm = snapshot.alarm;
    },
  } as unknown as TestDurableStorage;
}
