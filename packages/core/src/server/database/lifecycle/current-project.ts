import { channel } from 'node:diagnostics_channel';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import { resolveProjectFolder } from '../../files/project-paths.js';
import { ProjectDataError } from '../../project-data-error.js';
import {
  resolveRenkuStateDir,
  resolveRenkuStorageRoot,
  type RenkuConfigPathOptions,
} from '../../config/index.js';
import { openProjectFileStore } from '../../project-files/open-project-file-store.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import type { DatabaseSession } from './store.js';

const CURRENT_PROJECT_FILE = 'current-project.json';
const CURRENT_PROJECT_SCHEMA_GENERATION = 5;
const CURRENT_PROJECT_REQUIRED_SUGGESTION =
  'Open an existing project with `renku project open <project-name>`, or create a new project with `renku create <project-name> --title <title>`.';

export interface CurrentProject {
  projectName: string;
  projectId: string;
  projectFolder: string;
  databasePath: string;
  schemaGeneration: number;
  updatedAt: string;
}

export interface CurrentProjectReport extends CurrentProject {
  status: 'set' | 'unchanged' | 'closed';
}

export interface CurrentProjectHandle {
  currentProject: CurrentProject;
  session: DatabaseSession;
  files: ProjectFileStore;
}

export async function openCurrentProject(
  input: RenkuConfigPathOptions & { projectName: string }
): Promise<CurrentProjectReport> {
  const existing = await readCurrentProjectDescriptor(input);
  const { projectFolder, session } = await openProjectForName(input);
  try {
    const { readProjectRecord } = await import('../access/project.js');
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError(
        'PROJECT_DATA021',
        `Project database has no project row: ${session.databasePath}.`
      );
    }

    const now = new Date().toISOString();
    const currentProject: CurrentProject = {
      projectName: project.projectName,
      projectId: project.id,
      projectFolder,
      databasePath: session.databasePath,
      schemaGeneration: CURRENT_PROJECT_SCHEMA_GENERATION,
      updatedAt: now,
    };
    await writeCurrentProjectDescriptor(input, currentProject);
    return {
      ...currentProject,
      status: existing?.projectName === project.projectName ? 'unchanged' : 'set',
    };
  } finally {
    session.close();
  }
}

export async function readCurrentProject(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProjectReport | null> {
  const currentProject = await readCurrentProjectDescriptor(input);
  if (!currentProject) {
    return null;
  }
  return { ...currentProject, status: 'unchanged' };
}

export async function closeCurrentProject(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProjectReport | null> {
  const currentProject = await readCurrentProjectDescriptor(input);
  if (!currentProject) {
    return null;
  }
  await fs.rm(resolveCurrentProjectPath(input), { force: true });
  return { ...currentProject, status: 'closed' };
}

export async function openCurrentProjectHandle(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProjectHandle> {
  const currentProject = await readCurrentProjectDescriptor(input);
  if (!currentProject) {
    throw new ProjectDataError(
      'PROJECT_DATA202',
      'No current authoring project is open.',
      {
        issues: [
          createDiagnosticError(
            'PROJECT_DATA202',
            'No current authoring project is open.',
            { path: ['currentProject'] },
            CURRENT_PROJECT_REQUIRED_SUGGESTION
          ),
        ],
        suggestion: CURRENT_PROJECT_REQUIRED_SUGGESTION,
      }
    );
  }

  try {
    const { openProjectStore } = await import('./store.js');
    const session = openProjectStore({
      projectFolder: currentProject.projectFolder,
      create: false,
    });
    return { currentProject, session, files: openProjectFileStore(currentProject.projectFolder, session) };
  } catch (error) {
    throw new ProjectDataError(
      'PROJECT_DATA203',
      'The current authoring project is invalid.',
      {
        issues: [
          createDiagnosticError(
            'PROJECT_DATA203',
            error instanceof Error
              ? error.message
              : 'The current authoring project is invalid.',
            { path: ['currentProject'] },
            'Run `renku project open <project-name>` to refresh the current project.'
          ),
        ],
        suggestion:
          'Run `renku project open <project-name>` to refresh the current project.',
      }
    );
  }
}

const performanceChannel = channel('renku.performance');

export async function withCurrentProjectSession<T>(
  input: RenkuConfigPathOptions,
  fn: (handle: CurrentProjectHandle) => T | Promise<T>
): Promise<T> {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'success';
  try {
    const handle = await openCurrentProjectHandle(input);
    try {
      return await fn(handle);
    } finally {
      handle.session.close();
    }
  } catch (error) {
    outcome = 'failure';
    throw error;
  } finally {
    if (started !== undefined) {
      performanceChannel.publish({ package: 'core', phase: 'project-operation', durationMs: performance.now() - started, outcome });
    }
  }
}

async function openProjectForName(
  input: RenkuConfigPathOptions & { projectName: string }
): Promise<{ projectFolder: string; session: DatabaseSession }> {
  const { openProjectStore } = await import('./store.js');
  const storageRoot = await resolveRenkuStorageRoot(input);
  const projectFolder = resolveProjectFolder(storageRoot, input.projectName);
  return {
    projectFolder,
    session: openProjectStore({ projectFolder, create: false }),
  };
}

async function readCurrentProjectDescriptor(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProject | null> {
  try {
    const contents = await fs.readFile(resolveCurrentProjectPath(input), 'utf8');
    const parsed = JSON.parse(contents) as CurrentProject;
    if (!parsed.projectName || !parsed.projectFolder || !parsed.databasePath) {
      return null;
    }
    return parsed;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function writeCurrentProjectDescriptor(
  input: RenkuConfigPathOptions,
  descriptor: CurrentProject
): Promise<void> {
  const filePath = resolveCurrentProjectPath(input);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(descriptor, null, 2)}\n`, 'utf8');
}

/** Where Renku keeps the current authoring project pointer. */
export function resolveCurrentProjectPath(input: RenkuConfigPathOptions = {}): string {
  return path.join(resolveRenkuStateDir(input), CURRENT_PROJECT_FILE);
}

function isNodeError(error: unknown): error is Error & { code: string } {
  return error instanceof Error && typeof (error as { code?: unknown }).code === 'string';
}
