import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { ProjectDeleteReport } from '../../client/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import {
  closeCurrentProject,
  readCurrentProject,
} from '../project-selection/current-project-document.js';
import { ProjectDataError } from '../project-data-error.js';
import type { DeleteProjectInput } from '../project-data-service-contracts.js';
import { validateProjectName } from './project-name-validation.js';

export async function deleteProject(
  input: DeleteProjectInput
): Promise<ProjectDeleteReport> {
  validateProjectName(input.projectName);
  validateProjectDeletionConfirmation(input);

  const { projectFolder } = await currentCoreHost().projects.deleteProject(input);

  const currentProject = await readCurrentProject(input);
  if (currentProject?.projectFolder === projectFolder) {
    await closeCurrentProject(input);
  }

  return {
    projectName: input.projectName,
    projectPath: projectFolder,
    deleted: true,
  };
}

function validateProjectDeletionConfirmation(input: DeleteProjectInput): void {
  if (input.confirmationProjectName !== input.projectName) {
    throw new ProjectDataError(
      'PROJECT_DATA027',
      'Project deletion confirmation does not match the Project name.',
      {
        issues: [
          createDiagnosticError(
            'PROJECT_DATA027',
            'Type the exact Project name to confirm deletion.',
            { path: ['confirmationProjectName'], context: 'Project deletion' },
            `Type ${input.projectName} exactly.`
          ),
        ],
        suggestion: `Type ${input.projectName} exactly.`,
      }
    );
  }
}
