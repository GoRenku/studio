// Core's Drizzle Kit migrations as the cloud's build scripts read them, from Core's package
// folder (Core must be built first, pnpm build:core): its journal and each migration's SQL.
// Used by generate-project-database.mjs (the bundle) and local-end-to-end-check.mjs (the
// migrations run in Wrangler's local runtime), which load it with Node's type stripping.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE_PACKAGE_NAME = '@gorenku/studio-core';

/** One entry of Drizzle Kit's journal, `drizzle/meta/_journal.json`. */
export interface CoreJournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

/** Core's package folder, found from its built server entry. */
export function findCorePackageRoot(): string {
  let folder = path.dirname(fileURLToPath(import.meta.resolve(`${CORE_PACKAGE_NAME}/server`)));
  while (folder !== path.dirname(folder)) {
    const packageJson = path.join(folder, 'package.json');
    if (fs.existsSync(packageJson) && JSON.parse(fs.readFileSync(packageJson, 'utf8')).name === CORE_PACKAGE_NAME) {
      return folder;
    }
    folder = path.dirname(folder);
  }
  throw new Error(`CLOUD_PROJECT_DATABASE_CORE_MISSING Could not find the ${CORE_PACKAGE_NAME} package folder.`);
}

/**
 * Core's migration journal (`drizzle/meta/_journal.json`) and its migrations in journal order,
 * each journal entry with its SQL.
 */
export function readCoreMigrations(coreRoot = findCorePackageRoot()): {
  journal: { entries: CoreJournalEntry[] } & Record<string, unknown>;
  migrations: (CoreJournalEntry & { sql: string })[];
} {
  const drizzleFolder = path.join(coreRoot, 'drizzle');
  const journal = JSON.parse(fs.readFileSync(path.join(drizzleFolder, 'meta', '_journal.json'), 'utf8')) as { entries: CoreJournalEntry[] } & Record<string, unknown>;
  return {
    journal,
    migrations: journal.entries.map((entry) => ({ ...entry, sql: fs.readFileSync(path.join(drizzleFolder, `${entry.tag}.sql`), 'utf8') })),
  };
}

/** Core's Drizzle Kit command, as Core's local lifecycle runs it. */
export function drizzleKitCommand(coreRoot = findCorePackageRoot()): string {
  return path.join(path.dirname(createRequire(path.join(coreRoot, 'package.json')).resolve('drizzle-kit')), 'bin.cjs');
}
