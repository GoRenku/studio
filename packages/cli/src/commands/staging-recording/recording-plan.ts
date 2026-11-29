import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { stagingRecordingFrameCount } from '@gorenku/studio-core/client';
import type { CliCommandRuntime } from '../structured-command.js';

const MINIMUM_RECORDING_TIMEOUT_MS = 120_000;
/** Generous per-frame allowance; a 1280×720 frame records in about 15 ms. */
const RECORDING_MS_PER_FRAME = 250;

/** What a staging recording needs before the recorder page opens: the project, and how long to wait for the page. */
export interface StagingRecordingPlan {
  projectName: string;
  timeoutMs: number;
}

/** Checks the plan has a staging to record, before anything starts, and sizes the wait to its frames. */
export async function planStagingRecording(runtime: CliCommandRuntime, shotPlanId: string): Promise<StagingRecordingPlan> {
  const { homeDir, projectDataService } = runtime;
  const projectName = runtime.projectName ?? (await projectDataService.resolveStudioProjectRef({ homeDir })).name;
  const report = await projectDataService.readShotPlanStaging({ projectName, homeDir, shotPlanId });
  if (!report.staging) {
    throw recordingError('CLI_STAGING_NOT_FOUND', 'This Previs plan has no staging to record.', 'Write a staging with `renku shot-plan staging write` first.');
  }
  return {
    projectName,
    timeoutMs: Math.max(MINIMUM_RECORDING_TIMEOUT_MS, stagingRecordingFrameCount(report.staging.staging) * RECORDING_MS_PER_FRAME),
  };
}

export function recordingError(code: string, message: string, suggestion: string): StructuredError {
  return new StructuredError({
    code,
    message,
    issues: [createDiagnosticError(code, message, { path: ['shot-plan', 'staging', 'record'] }, suggestion)],
    suggestion,
  });
}
