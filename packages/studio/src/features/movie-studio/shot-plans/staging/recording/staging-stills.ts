import { stagingOnAirSpans, type FrameSpan, type ShotPlanStaging } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { createStageCameraRenderer } from './stage-camera-renderer';

/** Small pictures of a staging for the Record dialog, as image data URLs. */
export interface StagingStills {
  /** By cut id: the middle of the cut's time on air, through its camera. */
  cuts: ReadonlyMap<string, string>;
  /** By camera key: the middle of its first time on air, else of its first coverage, else of the staging. */
  cameras: ReadonlyMap<string, string>;
}

const STILL_HEIGHT = 90;

const middle = (span: FrameSpan) => Math.floor((span.startFrame + span.endFrame) / 2);

/** The frame each cut and each camera is pictured at. */
export function stagingStillFrames(staging: Pick<ShotPlanStaging, 'cameras' | 'cuts' | 'coverage' | 'frameCount'>) {
  const onAir = stagingOnAirSpans(staging);
  const coverage = [...(staging.coverage ?? [])].sort((a, b) => a.startFrame - b.startFrame);
  const whole = { startFrame: 0, endFrame: staging.frameCount };
  return {
    cuts: onAir.map((span) => ({ cutId: span.cutId, camera: span.camera, frame: middle(span) })),
    cameras: staging.cameras.map((camera) => {
      const span = onAir.find((entry) => entry.camera === camera.key)
        ?? coverage.find((entry) => entry.camera === camera.key)
        ?? whole;
      return { camera: camera.key, frame: middle(span) };
    }),
  };
}

/** Renders the stills through the recorder's stage, then releases it. */
export async function renderStagingStills(resolved: StudioResolvedStaging): Promise<StagingStills> {
  const { output } = resolved.staging;
  const width = Math.round((STILL_HEIGHT * output.width) / output.height);
  const stage = await createStageCameraRenderer(resolved, { width, height: STILL_HEIGHT });
  try {
    const picture = (frame: number, camera: string) => {
      stage.render(frame, camera);
      return stage.canvas.toDataURL('image/jpeg', 0.8);
    };
    const frames = stagingStillFrames(resolved.staging);
    return {
      cuts: new Map(frames.cuts.map((still) => [still.cutId, picture(still.frame, still.camera)])),
      cameras: new Map(frames.cameras.map((still) => [still.camera, picture(still.frame, still.camera)])),
    };
  } finally {
    stage.dispose();
  }
}
