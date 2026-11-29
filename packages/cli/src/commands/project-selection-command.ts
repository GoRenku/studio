import { readCurrentProject, openCurrentProject, closeCurrentProject } from '@gorenku/studio-core/server/project-selection';
import type { ProjectDataService, StudioProjectRef, StudioSelection } from '@gorenku/studio-core/server';
import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { RenkuCliIo } from '../cli.js';

export async function runProjectSelectionCommand(options: {
  input: string[];
  storageRoot?: string;
  /** Studio selection JSON for `select`; Story Arc when absent. */
  selection?: string;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number> {
  const [subcommand, projectName] = options.input;
  if (subcommand === 'list') {
    const { runProjectListCommand } = await import('./project-list-command.js');
    return await runProjectListCommand(options);
  }

  if (subcommand === 'current') {
    const current = await readCurrentProject({
      homeDir: options.homeDir,
      storageRoot: options.storageRoot,
    });
    if (options.json) {
      options.io.stdout.log(JSON.stringify({ project: current }, null, 2));
    } else {
      options.io.stdout.log(
        current
          ? `Current authoring project: ${current.projectName}`
          : 'No current authoring project is set.'
      );
    }
    return 0;
  }

  if (subcommand === 'open' && projectName) {
    const report = await openCurrentProject({
      projectName,
      homeDir: options.homeDir,
      storageRoot: options.storageRoot,
    });
    if (options.json) {
      options.io.stdout.log(JSON.stringify(report, null, 2));
    } else {
      options.io.stdout.log(`Current authoring project ${report.status}: ${report.projectName}`);
      options.io.stdout.log(`Database: ${report.databasePath}`);
    }
    return 0;
  }

  if (subcommand === 'close') {
    const report = await closeCurrentProject({
      homeDir: options.homeDir,
      storageRoot: options.storageRoot,
    });
    if (options.json) {
      options.io.stdout.log(JSON.stringify({ project: report }, null, 2));
    } else {
      options.io.stdout.log(
        report
          ? `Cleared current authoring project: ${report.projectName}`
          : 'No current authoring project was set.'
      );
    }
    return 0;
  }

  if (subcommand === 'migrate' && projectName) {
    const { createProjectDataService } = await import('@gorenku/studio-core/server');
    const report = await createProjectDataService().migrateProjectDatabase({
      projectName,
      homeDir: options.homeDir,
      storageRoot: options.storageRoot,
    });

    if (options.json) {
      options.io.stdout.log(JSON.stringify(report, null, 2));
    } else {
      options.io.stdout.log(`Renku project database migrated: ${report.projectName}`);
      options.io.stdout.log(`Project: ${report.projectPath}`);
      options.io.stdout.log(`Database: ${report.databasePath}`);
      options.io.stdout.log(
        `Pre-migration backup: ${report.preMigrationBackup?.backupPath ?? 'none'}`
      );
    }
    return 0;
  }

  if (subcommand === 'select' && projectName) {
    const { createProjectDataService, createStudioCoordinationService, createStudioOperationId, resolveRenkuStorageRoot } = await import('@gorenku/studio-core/server');
    const projectData = createProjectDataService();
    const project = await projectData.readProject({
      projectName,
      homeDir: options.homeDir,
    });
    const selection = options.selection === undefined
      ? { type: 'storyArc' as const }
      : await readFocusSelection(projectData, { projectName: project.projectName, value: options.selection, homeDir: options.homeDir });
    const projectRef: StudioProjectRef = {
      name: project.projectName,
      id: project.id,
      storageRoot: await resolveRenkuStorageRoot({ homeDir: options.homeDir }),
    };
    await createStudioCoordinationService({ homeDir: options.homeDir }).appendStudioEvent({
      type: 'studio.focusRequested',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection,
      },
      refresh: { project: true, library: true },
      source: { kind: 'cli', command: 'renku project select' },
      operationId: createStudioOperationId(),
    });

    if (options.json) {
      options.io.stdout.log(JSON.stringify({ project: projectRef }, null, 2));
    } else {
      options.io.stdout.log(`Studio project selection requested: ${projectRef.name}`);
    }
    return 0;
  }

  options.io.stderr.error(
    'Usage: renku project list|current|open <project-name>|close|select <project-name> [--selection <json>]|migrate <project-name>'
  );
  return 1;
}

/** Parses `--selection` and checks that it names something in the project before Studio is asked to show it. */
async function readFocusSelection(projectData: ProjectDataService, input: { projectName: string; value: string; homeDir?: string }): Promise<StudioSelection> {
  const { parseStudioSelection } = await import('@gorenku/studio-core/server');
  const location = { path: ['--selection'], context: 'renku CLI arguments' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.value);
  } catch {
    throw new StructuredError({
      code: 'CLI030',
      message: 'Studio selection must be valid JSON.',
      issues: [createDiagnosticError('CLI030', 'Could not parse --selection as JSON.', location,
        'Pass a Studio selection object such as {"type":"scene","id":"scene_..."}')],
    });
  }
  const selection = parseStudioSelection(parsed, location);
  if (!selection.valid) {
    throw new StructuredError({
      code: 'CLI031',
      message: 'Studio selection must be a Studio selection object.',
      issues: selection.issues,
    });
  }
  const context = await projectData.readStudioSelectionContext({ projectName: input.projectName, selection: selection.selection, homeDir: input.homeDir });
  if (!context.valid) {
    throw new StructuredError({
      code: 'CLI177',
      message: `Studio selection was not found in project ${input.projectName}.`,
      issues: context.diagnostics,
      suggestion: 'Use ids from the project, such as a revision and coverage video from renku shot-plan previs show.',
    });
  }
  return selection.selection;
}
