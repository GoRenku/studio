import fs from 'node:fs/promises';
import path from 'node:path';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { ProjectLibrary, ProjectSummary } from '../../../client/index.js';
import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../../config/index.js';
import { pathExists } from '../../files/path-existence.js';
import { RENKU_PROJECT_DIR, isPathInside, resolveProjectDatabasePath, resolveProjectFolder } from '../../files/project-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import { openProjectFileStore } from '../../project-files/open-project-file-store.js';
import { readProjectFromSession } from '../../resources/full-project.js';
import { migrateProjectDatabase } from '../lifecycle/migrator.js';
import { closeProjectStore, openProjectStore, type DatabaseSession } from '../lifecycle/store.js';
import type {
  CreateProjectDatabaseInput,
  DeletedLibraryProject,
  DeleteLibraryProjectInput,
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

  /** Every folder of the storage root that holds a Project database, each opened to read its summary. */
  async listProjects(input: RenkuConfigPathOptions): Promise<ProjectLibrary> {
    const storageRoot = await resolveRenkuStorageRoot(input);
    await assertDirectory(storageRoot, 'Configured storageRoot');
    const entries = await fs.readdir(storageRoot, { withFileTypes: true });
    const projects: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const projectFolder = resolveProjectFolder(storageRoot, entry.name);
      if (!(await isFile(resolveProjectDatabasePath(projectFolder)))) {
        continue;
      }

      projects.push(await this.#readProjectSummary(storageRoot, entry.name, projectFolder));
    }

    return { storageRoot, projects };
  }

  async #readProjectSummary(storageRoot: string, projectName: string, projectFolder: string): Promise<ProjectSummary> {
    let session: DatabaseSession | null = null;
    try {
      ({ session } = await this.openProject({ storageRoot, projectName, lifetime: 'operation' }));
      const project = readProjectFromSession({ session, projectFolder });
      return {
        projectName: project.projectName,
        title: project.title,
        folderPath: projectFolder,
        coverImage: project.coverImage,
        logline: project.logline,
        counts: project.counts,
        validationError: null,
      };
    } catch (error) {
      return {
        projectName,
        title: projectName,
        folderPath: projectFolder,
        coverImage: null,
        counts: null,
        validationError:
          error instanceof ProjectDataError
            ? { code: error.code, message: error.message, suggestion: error.suggestion }
            : {
                code: 'PROJECT_DATA022',
                message: error instanceof Error ? error.message : String(error),
              },
      };
    } finally {
      session?.close();
    }
  }

  async deleteProject(input: DeleteLibraryProjectInput): Promise<DeletedLibraryProject> {
    const storageRoot = await resolveRenkuStorageRoot(input);
    const projectFolder = resolveProjectFolder(storageRoot, input.projectName);
    if (!isPathInside(storageRoot, projectFolder)) {
      throw new ProjectDataError(
        'PROJECT_DATA025',
        `Project folder must stay inside the configured storage root: ${projectFolder}`
      );
    }
    if (!(await isFile(resolveProjectDatabasePath(projectFolder)))) {
      throw new ProjectDataError(
        'PROJECT_DATA020',
        `Project database not found for deletion: ${projectFolder}`,
        {
          issues: [
            createDiagnosticError(
              'PROJECT_DATA020',
              `Project does not exist: ${input.projectName}`,
              { path: ['projectName'], context: 'Project deletion' },
              'Refresh the Project Library and choose an existing Project.'
            ),
          ],
          suggestion: 'Refresh the Project Library and choose an existing Project.',
        }
      );
    }

    try {
      await fs.rm(projectFolder, { recursive: true });
    } catch (error) {
      throw new ProjectDataError(
        'PROJECT_DATA026',
        `Project could not be deleted: ${projectFolder}`,
        {
          issues: [
            createDiagnosticError(
              'PROJECT_DATA026',
              error instanceof Error ? error.message : 'Project deletion failed.',
              { path: ['projectName'], context: 'Project deletion' },
              'Check filesystem permissions and try again.'
            ),
          ],
          suggestion: 'Check filesystem permissions and try again.',
        }
      );
    }
    return { projectFolder };
  }
}

async function resolveLocalProjectFolder(input: RenkuConfigPathOptions & { projectName: string }): Promise<string> {
  const storageRoot = await resolveRenkuStorageRoot(input);
  return resolveProjectFolder(storageRoot, input.projectName);
}

async function assertDirectory(targetPath: string, label: string): Promise<void> {
  const stats = await fs.stat(targetPath);
  if (!stats.isDirectory()) {
    throw new ProjectDataError(
      'PROJECT_DATA023',
      `${label} is not a directory: ${targetPath}`
    );
  }
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
