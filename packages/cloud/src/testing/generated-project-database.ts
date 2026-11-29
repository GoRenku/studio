// Loads what scripts/generate-project-database.mjs wrote to generated/, for Node tests.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BundledProjectMigrations } from '../database/bundled-project-migrations.js';
import type { ProjectDatabaseTemplate } from '../database/project-database-template.js';

const generatedFolder = fileURLToPath(new URL('../../generated/', import.meta.url).href);

export async function readGeneratedProjectDatabase(): Promise<{ migrations: BundledProjectMigrations; template: ProjectDatabaseTemplate }> {
  const migrationsPath = path.join(generatedFolder, 'project-migrations.js');
  const templatePath = path.join(generatedFolder, 'project-template.json');
  if (!existsSync(migrationsPath) || !existsSync(templatePath)) {
    throw new Error('CLOUD_TEST_PROJECT_DATABASE_NOT_GENERATED Run `node scripts/generate-project-database.mjs` in packages/cloud (its pretest script does).');
  }
  const migrations = ((await import(/* @vite-ignore */ migrationsPath)) as { default: BundledProjectMigrations }).default;
  const template = JSON.parse(readFileSync(templatePath, 'utf8')) as ProjectDatabaseTemplate;
  return { migrations, template };
}
