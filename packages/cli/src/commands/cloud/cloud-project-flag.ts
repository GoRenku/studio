import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { RunCloudCommandOptions } from './cloud-command.js';

/** The Project a `renku cloud upload` or `download` moves, which it names with --project. */
export function requireCloudProjectName(options: RunCloudCommandOptions, subcommand: 'upload' | 'download'): string {
  if (options.project) {
    return options.project;
  }
  throw new StructuredError({
    code: 'CLI_CLOUD_PROJECT_REQUIRED',
    message: `renku cloud ${subcommand} needs the Project it moves.`,
    issues: [createDiagnosticError('CLI_CLOUD_PROJECT_REQUIRED', 'Missing --project.', { path: ['--project'], context: 'renku CLI arguments' })],
    suggestion: `Use \`renku cloud ${subcommand} --project <name>\`.`,
  });
}
