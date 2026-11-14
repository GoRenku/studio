import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { RenkuCliIo } from '../../cli.js';
import { runCloudDownloadCommand } from './cloud-download-command.js';
import { runCloudSignInCommand } from './cloud-sign-in-command.js';
import { runCloudSignOutCommand } from './cloud-sign-out-command.js';
import { runCloudUploadCommand } from './cloud-upload-command.js';

export interface RunCloudCommandOptions {
  input: string[];
  project?: string;
  storageRoot?: string;
  cloudOrigin?: string;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}

const CLOUD_SUBCOMMANDS: Record<string, (options: RunCloudCommandOptions) => Promise<number>> = {
  'sign-in': runCloudSignInCommand,
  'sign-out': runCloudSignOutCommand,
  upload: runCloudUploadCommand,
  download: runCloudDownloadCommand,
};

/** `renku cloud sign-in | sign-out | upload | download`: this computer's link to Renku Cloud, and moving Projects in and out. */
export async function runCloudCommand(options: RunCloudCommandOptions): Promise<number> {
  const subcommand = options.input.length === 1 ? CLOUD_SUBCOMMANDS[options.input[0] ?? ''] : undefined;
  if (!subcommand) {
    throw new StructuredError({
      code: 'CLI_CLOUD_COMMAND_UNKNOWN',
      message: 'Unknown cloud command.',
      issues: [
        createDiagnosticError(
          'CLI_CLOUD_COMMAND_UNKNOWN',
          options.input.length === 0 ? 'Missing cloud subcommand.' : `Unsupported cloud subcommand: ${options.input.join(' ')}`,
          { path: ['cloud'], context: 'renku CLI arguments' }
        ),
      ],
      suggestion: 'Use `renku cloud sign-in`, `renku cloud sign-out`, `renku cloud upload --project <name>` or `renku cloud download --project <name>`.',
    });
  }
  return await subcommand(options);
}
