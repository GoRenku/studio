import { chromium, type Browser } from 'playwright-core';
import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import {
  STAGING_RECORDER_STATUS_GLOBAL,
  stagingRecorderPath,
  stagingRecordingFrameCount,
  type ShotPlanStagingRecordingReport,
  type StagingRecorderStatus,
} from '@gorenku/studio-core/client';
import {
  STUDIO_DEV_SERVER_HOST,
  isStudioRuntimeDescriptorUsable,
  readStudioRuntimeDescriptor,
} from '@gorenku/studio-core/server';
import type { CliCommandRuntime } from '../structured-command.js';
import { resolveStudioProductLayout } from '../../runtime-composition/studio-product-layout.js';

const PAGE_TIMEOUT_MS = 60_000;
const MINIMUM_RECORDING_TIMEOUT_MS = 120_000;
/** Generous per-frame allowance; a 1280×720 frame records in about 15 ms. */
const RECORDING_MS_PER_FRAME = 250;

export interface StudioServerHandle {
  url: string;
  stop(): Promise<void>;
}

export interface ChromeRecordingDependencies {
  launchChrome(): Promise<Browser>;
  ensureStudioServer(homeDir: string | undefined): Promise<StudioServerHandle>;
}

const defaultDependencies: ChromeRecordingDependencies = {
  launchChrome: () => chromium.launch({ channel: 'chrome', headless: true }),
  ensureStudioServer,
};

/**
 * Records a staging the same way the Studio Record button does, by opening
 * Studio's recorder page in Chrome in the background. Starts Studio for the
 * recording when it is not running.
 */
export async function recordStagingInChrome(input: {
  runtime: CliCommandRuntime;
  shotPlanId: string;
  dependencies?: ChromeRecordingDependencies;
}): Promise<ShotPlanStagingRecordingReport> {
  const dependencies = input.dependencies ?? defaultDependencies;
  const { homeDir, projectDataService } = input.runtime;
  const projectName = input.runtime.projectName ?? (await projectDataService.resolveStudioProjectRef({ homeDir })).name;
  const report = await projectDataService.readShotPlanStaging({ projectName, homeDir, shotPlanId: input.shotPlanId });
  if (!report.staging) {
    throw recordingError('CLI_STAGING_NOT_FOUND', 'This Previs plan has no staging to record.', 'Write a staging with `renku shot-plan staging write` first.');
  }
  const timeoutMs = Math.max(MINIMUM_RECORDING_TIMEOUT_MS, stagingRecordingFrameCount(report.staging.staging) * RECORDING_MS_PER_FRAME);
  const server = await dependencies.ensureStudioServer(homeDir);
  let browser: Browser | undefined;
  try {
    browser = await dependencies.launchChrome().catch((error: unknown) => {
      throw recordingError(
        'CLI_STAGING_CHROME_MISSING',
        `Google Chrome could not be started for background recording: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        'Ask the user to press Record in the Staging tab in Studio, or install Google Chrome.'
      );
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${server.url}${stagingRecorderPath(projectName, input.shotPlanId)}`, { timeout: PAGE_TIMEOUT_MS });
    const status = await page.waitForFunction(
      `(() => { const status = window[${JSON.stringify(STAGING_RECORDER_STATUS_GLOBAL)}]; return status && status.state !== 'recording' ? status : null; })()`,
      undefined,
      { timeout: timeoutMs, polling: 500 }
    ).then((handle) => handle.jsonValue() as Promise<StagingRecorderStatus>).catch((error: unknown) => {
      throw recordingError(
        'CLI_STAGING_RECORDING_TIMEOUT',
        `The recorder page did not finish: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        'Open the Staging tab in Studio to check the staging, then record again.'
      );
    });
    if (status.state === 'failed') {
      throw recordingError(status.error.code, status.error.message, status.error.suggestion ?? 'Record again from the Staging tab in Studio.');
    }
    if (status.state !== 'done') {
      throw recordingError('CLI_STAGING_RECORDING_TIMEOUT', 'The recorder page stopped before finishing.', 'Record again from the Staging tab in Studio.');
    }
    return status.report;
  } finally {
    await browser?.close();
    await server.stop();
  }
}

async function ensureStudioServer(homeDir: string | undefined): Promise<StudioServerHandle> {
  const existing = await readStudioRuntimeDescriptor({ homeDir });
  if (existing && isStudioRuntimeDescriptorUsable(existing)) {
    return { url: existing.serverUrl, stop: async () => undefined };
  }
  // A temporary Studio for this recording only: a free port avoids any server
  // already holding Studio's usual port without being registered.
  const { startMovieStudioServer } = await import('@gorenku/studio/server');
  const server = await startMovieStudioServer({
    distPath: resolveStudioProductLayout().webAssetFiles,
    edition: 'local',
    host: STUDIO_DEV_SERVER_HOST,
    port: 0,
    log: () => undefined,
  });
  return { url: server.url, stop: () => server.stop() };
}

function recordingError(code: string, message: string, suggestion: string): StructuredError {
  return new StructuredError({
    code,
    message,
    issues: [createDiagnosticError(code, message, { path: ['shot-plan', 'staging', 'record'] }, suggestion)],
    suggestion,
  });
}
