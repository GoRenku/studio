import { uploadProjectToRenkuCloud, type CloudProjectUploadProgress } from '@gorenku/studio-core/server/cloud-account';
import type { RenkuCliIo } from '../../cli.js';
import type { RunCloudCommandOptions } from './cloud-command.js';
import { requireCloudProjectName } from './cloud-project-flag.js';

const PROGRESS_STEP_PERCENT = 10;

/** Sends --project from this computer to the signed-in Renku Cloud account as a new Project. */
export async function runCloudUploadCommand(options: RunCloudCommandOptions): Promise<number> {
  const projectName = requireCloudProjectName(options, 'upload');
  const report = await uploadProjectToRenkuCloud({
    homeDir: options.homeDir,
    storageRoot: options.storageRoot,
    projectName,
    onProgress: options.json ? undefined : createProgressPrinter(options.io),
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(report, null, 2));
    return 0;
  }
  options.io.stdout.log(`Uploaded ${report.projectName} to Renku Cloud at ${report.origin}${report.resumed ? ', going on from the last upload' : ''}.`);
  options.io.stdout.log(`Files: ${report.files} (${report.filesSent} sent, ${report.filesSkipped} already there); rows: ${report.rows} in ${report.tables} tables.`);
  if (report.preMigrationBackup !== null) {
    options.io.stdout.log(`Backup before the Project was brought to the current schema: ${report.preMigrationBackup}`);
  }
  return 0;
}

function createProgressPrinter(io: RenkuCliIo): (progress: CloudProjectUploadProgress) => void {
  let printedPercent = -1;
  return (progress) => {
    if (progress.step === 'finishing') {
      io.stdout.log('Finishing the upload…');
      return;
    }
    if (progress.step !== 'files') {
      return;
    }
    const percent = progress.total === 0 ? 100 : Math.floor(progress.sent / progress.total * 100 / PROGRESS_STEP_PERCENT) * PROGRESS_STEP_PERCENT;
    if (percent > printedPercent) {
      printedPercent = percent;
      io.stdout.log(`Sending files: ${progress.sent} of ${progress.total}${progress.skipped > 0 ? ` (${progress.skipped} already in Renku Cloud)` : ''}`);
    }
  };
}
