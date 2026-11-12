import { stagingRecorderPath, type ShotPlanStagingRecordingReport } from '@gorenku/studio-core/client';
import { readRenkuPublicOrigin } from '@gorenku/studio-core/server';
import type { CliCommandRuntime } from '../structured-command.js';
import { planStagingRecording, recordingError } from './recording-plan.js';

const SAVED_RECORDING_POLL_MS = 500;

export interface BrowserRecordingDependencies {
  now(): number;
  sleep(milliseconds: number): Promise<void>;
}

const defaultDependencies: BrowserRecordingDependencies = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

/**
 * Records a staging in Renku Cloud, where no browser runs beside the command.
 * Prints the recorder page's link first, for the person to open in their own
 * browser; the page records as it does locally and saves through Studio, and
 * the command waits for that saved recording and answers with it.
 */
export async function recordStagingInBrowser(input: {
  runtime: CliCommandRuntime;
  shotPlanId: string;
  dependencies?: BrowserRecordingDependencies;
}): Promise<ShotPlanStagingRecordingReport> {
  const dependencies = input.dependencies ?? defaultDependencies;
  const { runtime, shotPlanId } = input;
  const { projectName, timeoutMs } = await planStagingRecording(runtime, shotPlanId);
  const recorderUrl = `${readRenkuPublicOrigin()}${stagingRecorderPath(projectName, shotPlanId)}`;
  const handedOutAt = dependencies.now();
  const since = new Date(handedOutAt).toISOString();
  runtime.io.stdout.log(runtime.json ? JSON.stringify({ recorderUrl }) : `Open ${recorderUrl} in Google Chrome or Microsoft Edge to record the staging; waiting for the saved recording.`);
  for (;;) {
    const report = await runtime.projectDataService.readShotPlanStagingRecordingReport({ projectName, homeDir: runtime.homeDir, shotPlanId, since });
    if (report) {
      return report;
    }
    if (dependencies.now() - handedOutAt >= timeoutMs) {
      throw recordingError(
        'CLI_STAGING_RECORDING_TIMEOUT',
        `No recording was saved within ${Math.round(timeoutMs / 1000)} seconds of handing out the recorder link.`,
        `Ask the person to open the recorder link and keep the page open until it says the recording is saved, then run the command again. A recording saved after this command stopped is the newest revision in \`renku shot-plan previs show --shot-plan ${shotPlanId} --revision latest\`.`
      );
    }
    await dependencies.sleep(SAVED_RECORDING_POLL_MS);
  }
}
