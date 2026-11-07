import type { ShotPlanStagingRecordingReport } from './types.js';

/**
 * Studio's recorder page renders and records one staging without the app
 * around it. The agent opens it in a background browser and reads the status
 * the page publishes on `window[STAGING_RECORDER_STATUS_GLOBAL]`.
 */
export const STAGING_RECORDER_STATUS_GLOBAL = '__RENKU_STAGING_RECORDER__';

export type StagingRecorderStatus =
  | { state: 'recording'; frame: number; frameCount: number }
  | { state: 'done'; report: ShotPlanStagingRecordingReport }
  | { state: 'failed'; error: { code: string; message: string; suggestion?: string } };

export const STAGING_RECORDER_PATH_PREFIX = '/record/staging/';

export function stagingRecorderPath(projectName: string, shotPlanId: string): string {
  return `${STAGING_RECORDER_PATH_PREFIX}${encodeURIComponent(projectName)}/${encodeURIComponent(shotPlanId)}`;
}
