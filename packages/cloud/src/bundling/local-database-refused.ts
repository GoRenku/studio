import { StructuredError } from '@gorenku/studio-diagnostics';

/**
 * Bundled in place of better-sqlite3, drizzle-orm/better-sqlite3 and
 * drizzle-kit (see the `alias` in wrangler.jsonc). Core's database code for
 * this computer ships in the Worker bundle, but the cloud runs Core on Durable
 * Object SQLite only, so any use of these packages is refused.
 */
function refuseLocalDatabase(): never {
  throw new StructuredError({
    code: 'CLOUD_LOCAL_DATABASE_REFUSED',
    message: 'Renku Cloud does not open database files on a disk.',
    suggestion: 'Run Project work through the Project object, whose database host is Durable Object SQLite.',
  });
}

/** Stands for the better-sqlite3 `Database` class. */
export default class RefusedLocalDatabase {
  constructor() {
    refuseLocalDatabase();
  }
}

/** Stands for drizzle-orm/better-sqlite3's `drizzle`. */
export function drizzle(): never {
  refuseLocalDatabase();
}
