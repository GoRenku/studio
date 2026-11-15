// The local end-to-end check's Worker for Core's migrations in Durable Object SQLite, run only in
// Wrangler's local runtime by scripts/local-end-to-end-check.mjs and never deployed. Each request
// gets a new object, which loads the Project database the request carries (exported on this
// computer, as the Project template is) and then starts as a ProjectObject starts: the file index
// tables, then the migrations newer than the database, through the ProjectObject's own database
// host. So a migration that Durable Object SQLite refuses, the compound-SELECT limit included,
// fails here before it is deployed.
import { DurableObject } from 'cloudflare:workers';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { BundledProjectMigrations } from '../src/database/bundled-project-migrations.js';
import { DurableProjectDatabaseHost } from '../src/database/durable-project-database-host.js';
import { writeProjectDatabaseTemplate, type ProjectDatabaseTemplate } from '../src/database/project-database-template.js';

interface MigrationCheckEnv {
  MIGRATION_CHECK: DurableObjectNamespace<MigrationCheckObject>;
  RENKU_BUCKET: R2Bucket;
}

/** A Project database as the check exported it, and the migrations to bring it to. */
export interface MigrationCheckRequest {
  database: ProjectDatabaseTemplate;
  migrations: BundledProjectMigrations;
}

export type MigrationCheckAnswer =
  | { migrated: true; generation: number; applied: number }
  | { migrated: false; error: { code: string; message: string } };

/** The check's Projects are never listed or deleted through a library. */
const NO_LIBRARY = {
  listProjects: async () => {
    throw new Error('The migration check has no Project Library.');
  },
  deleteProject: async () => {
    throw new Error('The migration check has no Project Library.');
  },
};

function appliedMigrations(storage: DurableObjectStorage): number {
  return Number(storage.sql.exec('SELECT count(*) AS applied FROM __drizzle_migrations').one().applied);
}

export class MigrationCheckObject extends DurableObject<MigrationCheckEnv> {
  async migrate(check: MigrationCheckRequest): Promise<MigrationCheckAnswer> {
    const storage = this.ctx.storage;
    storage.transactionSync(() => writeProjectDatabaseTemplate(storage, check.database));
    const before = appliedMigrations(storage);
    const host = new DurableProjectDatabaseHost({
      storage,
      bucket: this.env.RENKU_BUCKET,
      accountId: 'migration-check',
      projectId: this.ctx.id.toString(),
      projectName: 'migration-check',
      projectTemplate: check.database,
      migrations: check.migrations,
      library: NO_LIBRARY,
    });
    try {
      await host.prepare();
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      return { migrated: false, error: { code: error.code, message: error.message } };
    }
    const generation = Number(storage.sql.exec('SELECT generation FROM project_store_schema WHERE singleton_id = 1').one().generation);
    return { migrated: true, generation, applied: appliedMigrations(storage) - before };
  }
}

export default {
  async fetch(request, env) {
    const check = await request.json<MigrationCheckRequest>();
    const object = env.MIGRATION_CHECK.get(env.MIGRATION_CHECK.newUniqueId());
    return Response.json(await object.migrate(check));
  },
} satisfies ExportedHandler<MigrationCheckEnv>;
