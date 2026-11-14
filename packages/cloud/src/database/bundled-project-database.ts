import migrations from '../../generated/project-migrations.js';
import template from '../../generated/project-template.json';
import type { BundledProjectMigrations } from './bundled-project-migrations.js';
import type { ProjectDatabaseTemplate } from './project-database-template.js';

/** Core's migrations and the empty Project template, as scripts/generate-project-database.mjs wrote them for the Worker bundle. */
export const BUNDLED_PROJECT_MIGRATIONS: BundledProjectMigrations = migrations;
export const BUNDLED_PROJECT_TEMPLATE = template as ProjectDatabaseTemplate;
