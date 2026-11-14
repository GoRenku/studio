// Exports a Project database on this computer as the cloud loads one into Durable Object SQLite:
// its tables (CREATE TABLE statements, columns and rows), then its indexes, triggers and views.
// SQLite's own objects are left out. Values are text, numbers and null, which JSON and Durable
// Object SQLite both keep exactly; any other value fails the export.
// Used by generate-project-database.mjs (the empty Project template) and publish-sample-film.mjs.
import Database from 'better-sqlite3';

/** The database's tables with their rows, then its indexes, triggers and views; SQLite's own objects are left out. */
export function exportProjectDatabase(databasePath) {
  const database = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    const objects = database
      .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid")
      .all();
    return {
      tables: objects.filter((object) => object.type === 'table').map((table) => exportTable(database, table)),
      finishingStatements: objects.filter((object) => object.type !== 'table').map((object) => object.sql),
    };
  } finally {
    database.close();
  }
}

function exportTable(database, table) {
  const select = database.prepare(`SELECT * FROM "${table.name.replaceAll('"', '""')}"`).raw(true).safeIntegers(true);
  return {
    name: table.name,
    createStatement: table.sql,
    columns: select.columns().map((column) => column.name),
    rows: select.all().map((row) => row.map((value) => templateValue(table.name, value))),
  };
}

/** Template values are text, numbers and null, which JSON and Durable Object SQLite both keep exactly. */
function templateValue(tableName, value) {
  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new Error(`CLOUD_PROJECT_TEMPLATE_VALUE_UNSUPPORTED ${tableName} holds an integer beyond the safe JavaScript range.`);
    }
    return Number(value);
  }
  if (value === null || typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  throw new Error(`CLOUD_PROJECT_TEMPLATE_VALUE_UNSUPPORTED ${tableName} holds a binary value; the template holds text, numbers and null.`);
}
