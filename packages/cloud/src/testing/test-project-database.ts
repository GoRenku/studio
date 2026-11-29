// Node test stand-in for a Project database made on a person's computer: Core creates the
// Project in a Durable Object database stand-in, and its tables with their rows, then its indexes,
// are exported as scripts/project-database-export.mjs exports a local database.
import { createProjectDataService, runWithCoreHost } from '@gorenku/studio-core/server';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createProjectObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import type { ProjectDatabaseTemplate, ProjectTemplateValue } from '../database/project-database-template.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { readGeneratedProjectDatabase } from './generated-project-database.js';
import { MemoryBucket } from './memory-bucket.js';
import { NO_SAMPLE_FILM_PLACEMENT } from './sample-film-placements.js';
import { sqliteDurableStorage } from './sqlite-durable-storage.js';
import { noStudioConnections } from './no-studio-connections.js';

/** The tables the cloud keeps beside Core's, which a local install does not have. */
const CLOUD_TABLES = new Set(['project_file', 'released_blob', 'pending_upload']);

function exportDatabase(storage: DurableObjectStorage): ProjectDatabaseTemplate {
  const objects = storage.sql
    .exec<{ type: string; name: string; tbl_name: string; sql: string }>("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid")
    .toArray()
    .filter((object) => !CLOUD_TABLES.has(object.tbl_name));
  return {
    tables: objects.filter((object) => object.type === 'table').map((table) => {
      const cursor = storage.sql.exec(`SELECT * FROM "${table.name}"`);
      return { name: table.name, createStatement: table.sql, columns: cursor.columnNames, rows: [...cursor.raw()] as ProjectTemplateValue[][] };
    }),
    finishingStatements: objects.filter((object) => object.type !== 'table').map((object) => object.sql),
  };
}

/** A new Project of `projectName` titled `title`, its database exported with its rows. */
export async function createTestProjectDatabase(projectName: string, title: string): Promise<ProjectDatabaseTemplate> {
  const { migrations, template } = await readGeneratedProjectDatabase();
  const storage = sqliteDurableStorage();
  const projects = new DurableProjectDatabaseHost({
    storage,
    bucket: new MemoryBucket() as unknown as R2Bucket,
    accountId: 'computer',
    projectId: 'local-project',
    projectName,
    projectTemplate: template,
    migrations,
    library: { listProjects: async () => ({ storageRoot: '/computer', projects: [] }), deleteProject: async () => ({ projectFolder: '/computer' }) },
  });
  await projects.prepare();
  const coreHost = createProjectObjectCoreHost({
    projects,
    accountState: new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'computer', sockets: noStudioConnections }),
    productFiles: new BundledProductFileSource({ visualLanguageCatalog: {}, skills: {} }),
    publicOrigin: 'https://renku.example',
    sampleFilm: NO_SAMPLE_FILM_PLACEMENT,
  });
  await runWithCoreHost(coreHost, () => createProjectDataService().createMovieProject({ projectName, title }));
  return exportDatabase(storage);
}
