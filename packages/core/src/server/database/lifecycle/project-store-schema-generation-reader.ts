import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE_PACKAGE_NAME = '@gorenku/studio-core';
const DRIZZLE_JOURNAL_PATH = join('drizzle', 'meta', '_journal.json');
const SCHEMA_GENERATION_STATEMENTS = [
  // The migration that creates `project_store_schema` inserts its one row.
  /\binsert\s+into\s+[`"]?project_store_schema[`"]?\s*\(\s*[`"]?singleton_id[`"]?\s*,\s*[`"]?generation[`"]?\s*\)\s*values\s*\(\s*1\s*,\s*(\d+)\s*\)/gi,
  // Every later migration that needs a new generation updates that row.
  /\bupdate\s+[`"]?project_store_schema[`"]?\s+set\s+[`"]?generation[`"]?\s*=\s*(\d+)\b/gi,
];

/** Drizzle Kit's migration journal, `drizzle/meta/_journal.json`. */
export interface ProjectStoreMigrationJournal {
  entries: readonly { tag: string }[];
}

interface DrizzleJournalFile {
  entries?: { tag?: unknown }[];
}

export class ProjectStoreSchemaGenerationResolutionError extends Error {
  public readonly code = 'PROJECT_DATA045';
}

let cachedProjectStoreSchemaGeneration: number | undefined;

export function resolveCurrentProjectStoreSchemaGeneration(): number {
  cachedProjectStoreSchemaGeneration ??=
    readCurrentProjectStoreSchemaGeneration();
  return cachedProjectStoreSchemaGeneration;
}

/**
 * The project store schema generation of the newest migration that sets one,
 * from Drizzle Kit's journal and each migration's SQL keyed by journal tag.
 * Reads no files, so a build that bundles the migrations can use it.
 */
export function projectStoreSchemaGenerationFromMigrations(input: {
  journal: ProjectStoreMigrationJournal;
  migrationSqlByTag: Readonly<Record<string, string>>;
}): number {
  for (const entry of [...input.journal.entries].reverse()) {
    const migrationSql = input.migrationSqlByTag[entry.tag];
    if (migrationSql === undefined) {
      throw new ProjectStoreSchemaGenerationResolutionError(
        `Project database migration ${entry.tag} has no SQL.`
      );
    }
    const generation = migrationSchemaGeneration(migrationSql);
    if (generation !== null) {
      return generation;
    }
  }
  throw new ProjectStoreSchemaGenerationResolutionError(
    'Project database migrations do not define a project store schema generation.'
  );
}

/** The generation the migration's last generation statement sets, if any. */
function migrationSchemaGeneration(migrationSql: string): number | null {
  let last: { index: number; generation: number } | null = null;
  for (const statement of SCHEMA_GENERATION_STATEMENTS) {
    for (const match of migrationSql.matchAll(statement)) {
      if (last === null || match.index > last.index) {
        last = { index: match.index, generation: Number.parseInt(match[1]!, 10) };
      }
    }
  }
  return last?.generation ?? null;
}

function readCurrentProjectStoreSchemaGeneration(): number {
  const packageRoot = findCorePackageRoot(
    dirname(fileURLToPath(import.meta.url))
  );
  const journal = readDrizzleJournal(packageRoot);
  const migrationSqlByTag = Object.fromEntries(
    journal.entries.map((entry) => [
      entry.tag,
      readMigrationSql(packageRoot, entry.tag),
    ])
  );
  return projectStoreSchemaGenerationFromMigrations({
    journal,
    migrationSqlByTag,
  });
}

function readDrizzleJournal(packageRoot: string): ProjectStoreMigrationJournal {
  const journalPath = join(packageRoot, DRIZZLE_JOURNAL_PATH);
  if (!existsSync(journalPath)) {
    throw new ProjectStoreSchemaGenerationResolutionError(
      `Project database migration journal was not found at ${journalPath}.`
    );
  }
  const journal = JSON.parse(
    readFileSync(journalPath, 'utf8')
  ) as DrizzleJournalFile;
  if (!Array.isArray(journal.entries)) {
    throw new ProjectStoreSchemaGenerationResolutionError(
      `Project database migration journal is missing entries: ${journalPath}.`
    );
  }
  const entries = journal.entries.map((entry) => {
    if (typeof entry.tag !== 'string' || entry.tag.length === 0) {
      throw new ProjectStoreSchemaGenerationResolutionError(
        `Project database migration journal has an entry without a tag: ${journalPath}.`
      );
    }
    return { tag: entry.tag };
  });
  return { entries };
}

function readMigrationSql(packageRoot: string, migrationTag: string): string {
  const migrationPath = join(packageRoot, 'drizzle', `${migrationTag}.sql`);
  if (!existsSync(migrationPath)) {
    throw new ProjectStoreSchemaGenerationResolutionError(
      `Project database migration was not found at ${migrationPath}.`
    );
  }
  return readFileSync(migrationPath, 'utf8');
}

function findCorePackageRoot(startFolder: string): string {
  let currentFolder = startFolder;

  while (currentFolder !== dirname(currentFolder)) {
    const packageJsonPath = join(currentFolder, 'package.json');
    if (existsSync(packageJsonPath)) {
      const packageJson = JSON.parse(
        readFileSync(packageJsonPath, 'utf8')
      ) as { name?: string };

      if (packageJson.name === CORE_PACKAGE_NAME) {
        return currentFolder;
      }
    }

    currentFolder = dirname(currentFolder);
  }

  throw new ProjectStoreSchemaGenerationResolutionError(
    `Could not resolve the ${CORE_PACKAGE_NAME} package root from ${startFolder}.`
  );
}
