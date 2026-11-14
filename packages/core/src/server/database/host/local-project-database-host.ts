import fs from 'node:fs/promises';
import path from 'node:path';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../../config/index.js';
import { pathExists } from '../../files/path-existence.js';
import { RENKU_PROJECT_DIR, isPathInside, resolveProjectDatabasePath, resolveProjectFolder } from '../../files/project-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import { openProjectFileStore } from '../../project-files/open-project-file-store.js';
import { migrateProjectDatabase } from '../lifecycle/migrator.js';
import { closeProjectStore, openProjectStore } from '../lifecycle/store.js';
import type {
  CreateProjectDatabaseInput,
  MigrateProjectInput,
  OpenedProject,
  OpenProjectInput,
  ProjectDatabaseHost,
  ProjectMigrationResult,
} from './project-database-host.js';

/**
 * Project databases in Project folders on this computer: `.renku/project.sqlite`
 * opened with better-sqlite3, migrated with Drizzle Kit after a backup.
 */
export class LocalProjectDatabaseHost implements ProjectDatabaseHost {
  async openProject(input: OpenProjectInput): Promise<OpenedProject> {
    const projectFolder = await resolveLocalProjectFolder(input);
    const session = openProjectStore({ projectFolder, create: false, lifetime: input.lifetime });
    return { projectName: input.projectName, projectFolder, session, files: openProjectFileStore(projectFolder, session) };
  }

  async createProject(input: CreateProjectDatabaseInput): Promise<OpenedProject> {
    const storageRoot = await resolveRenkuStorageRoot(input);
    await fs.mkdir(storageRoot, { recursive: true });
    const projectFolder = resolveProjectFolder(storageRoot, input.projectName);
    if (!isPathInside(storageRoot, projectFolder)) {
      throw new ProjectDataError(
        'PROJECT_DATA025',
        `Project folder must stay inside the configured storage root: ${projectFolder}`
      );
    }
    if (await pathExists(projectFolder)) {
      throw new ProjectDataError(
        'PROJECT_DATA024',
        `Project folder already exists: ${projectFolder}`,
        {
          issues: [
            createDiagnosticError(
              'PROJECT_DATA024',
              `Folder name is already in use: ${input.projectName}`,
              { path: ['projectName'], context: 'Project creation' },
              'Choose another Folder name.'
            ),
          ],
          suggestion: 'Choose another Folder name.',
        }
      );
    }
    await fs.mkdir(path.join(projectFolder, RENKU_PROJECT_DIR), { recursive: true });
    migrateProjectDatabase(resolveProjectDatabasePath(projectFolder));
    const session = openProjectStore({ projectFolder, create: true });
    return { projectName: input.projectName, projectFolder, session, files: openProjectFileStore(projectFolder, session) };
  }

  async migrateProject(input: MigrateProjectInput): Promise<ProjectMigrationResult> {
    const projectFolder = await resolveLocalProjectFolder(input);
    const databasePath = resolveProjectDatabasePath(projectFolder);
    if (!(await pathExists(databasePath))) {
      throw new ProjectDataError(
        'PROJECT_DATA020',
        `Project database not found at ${databasePath}.`
      );
    }
    closeProjectStore({ projectFolder });
    const migration = migrateProjectDatabase(databasePath);
    const session = openProjectStore({ projectFolder, create: false,
      preMigrationBackup: migration.preMigrationBackup });
    session.close();
    return { projectFolder, databasePath, preMigrationBackup: migration.preMigrationBackup };
  }
}

async function resolveLocalProjectFolder(input: RenkuConfigPathOptions & { projectName: string }): Promise<string> {
  const storageRoot = await resolveRenkuStorageRoot(input);
  return resolveProjectFolder(storageRoot, input.projectName);
}
