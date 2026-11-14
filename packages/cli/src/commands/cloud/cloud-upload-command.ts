import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import { uploadProjectToRenkuCloud } from '@gorenku/studio-core/server/cloud-account';
import type { RenkuCliIo } from '../../cli.js';
import type { RunCloudCommandOptions } from './cloud-command.js';

const PROGRESS_STEP_PERCENT = 10;
const MEGABYTE = 1_000_000;

/** Sends `--project` to Renku Cloud as a new project, straight to its storage. */
export async function runCloudUploadCommand(options: RunCloudCommandOptions): Promise<number> {
  if (!options.project) {
    throw new StructuredError({
      code: 'CLI_CLOUD_UPLOAD_PROJECT_REQUIRED',
      message: 'renku cloud upload needs --project.',
      issues: [createDiagnosticError('CLI_CLOUD_UPLOAD_PROJECT_REQUIRED', 'Missing --project.', { path: ['cloud', 'upload'], context: 'renku CLI arguments' })],
      suggestion: 'Run `renku cloud upload --project <name>` with the project name as the Project Library shows it.',
    });
  }
  const progress = options.json ? null : createProgressPrinter(options.io);
  const report = await uploadProjectToRenkuCloud({
    homeDir: options.homeDir,
    projectName: options.project,
    onListed: progress?.listed,
    onSent: progress?.sent,
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(report, null, 2));
    return 0;
  }
  options.io.stdout.log(`${report.projectName} is in Renku Cloud: ${report.origin}`);
  options.io.stdout.log(`Sent ${report.sentFiles} of ${report.fileCount} files (${megabytes(report.sentBytes)}); the rest were already in storage.`);
  options.io.stdout.log('Renku Cloud shows it after a quick restart if it is open and idle, or at its next wake.');
  return 0;
}

function createProgressPrinter(io: RenkuCliIo) {
  let totalBytes = 0;
  let printedPercent = -1;
  return {
    listed: (listed: { fileCount: number; totalBytes: number }) => {
      totalBytes = listed.totalBytes;
      io.stdout.log(`${listed.fileCount} files, ${megabytes(listed.totalBytes)}; sending what Renku Cloud does not have yet…`);
    },
    sent: (sent: { files: number; bytes: number }) => {
      const percent = totalBytes > 0 ? Math.floor((sent.bytes / totalBytes) * 100 / PROGRESS_STEP_PERCENT) * PROGRESS_STEP_PERCENT : 100;
      if (percent > printedPercent) {
        printedPercent = percent;
        io.stdout.log(`  ${percent}% (${megabytes(sent.bytes)}, ${sent.files} files)`);
      }
    },
  };
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / MEGABYTE)} MB`;
}
