import { useCallback, useRef, useState } from 'react';
import { readStudioShotPlanStaging, recordStudioShotPlanStaging } from '@/services/shot-plan-staging/api';
import type { StudioStagingRecording } from '@/services/shot-plan-staging/contracts';
import { StudioApiError } from '@/services/studio-api-errors';
import { stagingRecordingFrameCount } from '@gorenku/studio-core/client';
import { recordStagingVideos, StagingRecordingError } from './frame-recorder';

export type StagingRecordingStatus =
  | { state: 'idle' }
  | { state: 'recording'; frame: number; frameCount: number }
  | { state: 'saving' }
  | { state: 'done'; report: StudioStagingRecording }
  | { state: 'failed'; code: string; message: string; suggestion?: string };

/**
 * Records the saved staging: waits for pending edits to save, reads the
 * exact saved staging, renders the cut and every coverage video, and uploads
 * them together as the next revision.
 */
export function useStagingRecording(input: { projectName: string; shotPlanId: string; flushPending(): Promise<boolean> }) {
  const [status, setStatus] = useState<StagingRecordingStatus>({ state: 'idle' });
  const abort = useRef<AbortController | null>(null);

  const record = useCallback(async () => {
    const controller = new AbortController();
    abort.current = controller;
    const result = await recordSavedStaging({
      ...input,
      signal: controller.signal,
      onStatus: setStatus,
    });
    abort.current = null;
    setStatus(result);
    return result;
  }, [input]);

  return {
    status,
    record,
    cancel: () => abort.current?.abort(),
    reset: () => setStatus({ state: 'idle' }),
  };
}

/** Shared by the Record button and the recorder page the agent opens. */
export async function recordSavedStaging(input: {
  projectName: string;
  shotPlanId: string;
  flushPending?(): Promise<boolean>;
  signal?: AbortSignal;
  onStatus(status: StagingRecordingStatus): void;
}): Promise<StagingRecordingStatus> {
  try {
    if (input.flushPending && !(await input.flushPending())) {
      return { state: 'failed', code: 'STUDIO_STAGING_UNSAVED', message: 'The latest changes could not be saved, so nothing was recorded.' };
    }
    const report = await readStudioShotPlanStaging({ projectName: input.projectName, shotPlanId: input.shotPlanId, signal: input.signal });
    if (!report.staging || !report.resolvedHash) {
      return { state: 'failed', code: 'STUDIO_STAGING_EMPTY', message: 'This plan has no staging to record.' };
    }
    input.onStatus({ state: 'recording', frame: 0, frameCount: stagingRecordingFrameCount(report.staging.staging) });
    const videos = await recordStagingVideos({
      resolved: report.staging,
      signal: input.signal,
      onProgress: (frame, frameCount) => {
        if (frame % 6 === 0 || frame === frameCount) input.onStatus({ state: 'recording', frame, frameCount });
      },
    });
    input.onStatus({ state: 'saving' });
    const saved = await recordStudioShotPlanStaging({
      projectName: input.projectName,
      shotPlanId: input.shotPlanId,
      resolvedHash: report.resolvedHash,
      ...videos,
    });
    return { state: 'done', report: saved };
  } catch (caught) {
    if (caught instanceof StagingRecordingError || caught instanceof StudioApiError) {
      return { state: 'failed', code: caught.code ?? 'STUDIO_STAGING_RECORDING_FAILED', message: caught.message, suggestion: caught.suggestion };
    }
    if (caught instanceof DOMException && caught.name === 'AbortError') {
      return { state: 'idle' };
    }
    return { state: 'failed', code: 'STUDIO_STAGING_RECORDING_FAILED', message: caught instanceof Error ? caught.message : String(caught) };
  }
}
