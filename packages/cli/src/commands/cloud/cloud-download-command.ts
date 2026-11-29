import { downloadProjectFromRenkuCloud, type CloudProjectDownloadProgress } from '@gorenku/studio-core/server/cloud-account';
import type { RenkuCliIo } from '../../cli.js';
import { appendProjectLibraryRefreshEvent } from '../project-library-refresh.js';
import type { RunCloudCommandOptions } from './cloud-command.js';
import { requireCloudProjectName } from './cloud-project-flag.js';

const PROGRESS_STEP_PERCENT = 10;

/** Brings --project from the signed-in Renku Cloud account into this computer's Project Library. */
export async function runCloudDownloadCommand(options: RunCloudCommandOptions): Promise<number> {
  const projectName = requireCloudProjectName(options, 'download');
  const report = await downloadProjectFromRenkuCloud({
    homeDir: options.homeDir,
    storageRoot: options.storageRoot,
    projectName,
    onProgress: options.json ? undefined : createProgressPrinter(options.io),
  });
  await appendProjectLibraryRefreshEvent({
    options,
    command: 'cloud download',
    completedAction: 'The Project is in the Project Library',
    projectName: report.projectName,
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(report, null, 2));
    return 0;
  }
  options.io.stdout.log(`Downloaded ${report.projectName} from Renku Cloud at ${report.origin}.`);
  options.io.stdout.log(`Project: ${report.projectPath}`);
  options.io.stdout.log(`Files: ${report.files}; rows: ${report.rows} in ${report.tables} tables.`);
  return 0;
}

function createProgressPrinter(io: RenkuCliIo): (progress: CloudProjectDownloadProgress) => void {
  let printedPercent = -1;
  return (progress) => {
    if (progress.step !== 'files') {
      return;
    }
    const percent = progress.total === 0 ? 100 : Math.floor(progress.received / progress.total * 100 / PROGRESS_STEP_PERCENT) * PROGRESS_STEP_PERCENT;
    if (percent > printedPercent) {
      printedPercent = percent;
      io.stdout.log(`Receiving files: ${progress.received} of ${progress.total}`);
    }
  };
}
