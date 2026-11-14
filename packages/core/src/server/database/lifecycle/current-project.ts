import { channel } from 'node:diagnostics_channel';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import { ProjectDataError } from '../../project-data-error.js';
import type { RenkuConfigPathOptions } from '../../config/index.js';
import { currentCoreHost } from '../../core-host/core-host.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';
import {
  readCurrentProjectDescriptor,
  writeCurrentProjectDescriptor,
  type CurrentProject,
  type CurrentProjectReport,
} from '../../project-selection/current-project-document.js';
import type { DatabaseSession } from './store.js';

const CURRENT_PROJECT_SCHEMA_GENERATION = 5;
const CURRENT_PROJECT_REQUIRED_SUGGESTION =
  'Open an existing project with `renku project open <project-name>`, or create a new project with `renku create <project-name> --title <title>`.';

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
    const { session, files } = await currentCoreHost().projects.openProject({
      ...input,
      projectName: currentProject.projectName,
      lifetime: 'operation',
    });
    return { currentProject, session, files };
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
  return await currentCoreHost().projects.openProject({ ...input, lifetime: 'operation' });
}
