import type {
  FrameSpan,
  ShotPlanStaging,
  StagingCameraRun,
  StagingCoverageSpan,
  StagingOnAirSpan,
} from './types.js';

type CutsAndCoverage = Pick<ShotPlanStaging, 'cameras' | 'cuts' | 'coverage' | 'frameCount'>;

/** The span each cut keeps its camera on air: up to the next cut, or to the end. */
export function stagingOnAirSpans(staging: Pick<ShotPlanStaging, 'cuts' | 'frameCount'>): StagingOnAirSpan[] {
  return staging.cuts.map((cut, index) => ({
    cutId: cut.id,
    camera: cut.camera,
    startFrame: cut.frame,
    endFrame: staging.cuts[index + 1]?.frame ?? staging.frameCount,
  }));
}

/**
 * Every stretch each camera films, in camera order and then in time: its
 * on-air spans and its coverage, merged where they overlap or touch.
 */
export function stagingCameraRuns(staging: CutsAndCoverage): StagingCameraRun[] {
  const onAir = stagingOnAirSpans(staging);
  return staging.cameras.flatMap((camera) => {
    const cameraOnAir = mergeSpans(onAir.filter((span) => span.camera === camera.key));
    const coverage = (staging.coverage ?? []).filter((entry) => entry.camera === camera.key);
    return mergeSpans([...cameraOnAir, ...coverage]).map((run) => {
      const inside = cameraOnAir.filter((span) => span.startFrame >= run.startFrame && span.endFrame <= run.endFrame);
      return { camera: camera.key, ...run, onAir: inside, extra: subtractSpans(run, inside) };
    });
  });
}

/** Whether the cuts keep `cameraKey` on air from the first frame to the last. */
export function stagingCameraOnAirThroughout(staging: Pick<ShotPlanStaging, 'cuts' | 'frameCount'>, cameraKey: string): boolean {
  return stagingOnAirSpans(staging).every((span) => span.camera === cameraKey);
}

/**
 * The coverage videos a recording films, in time order and then camera order.
 * A full-length camera films the whole staging, taking in its extra coverage,
 * unless the cuts already keep it on air throughout. Every other camera films
 * each of its runs that has extra coverage, whole.
 */
export function stagingCoverageSpans(staging: CutsAndCoverage): StagingCoverageSpan[] {
  const order = new Map(staging.cameras.map((camera, index) => [camera.key, index]));
  const fullLength = new Set(staging.cameras.filter((camera) => camera.fullLength).map((camera) => camera.key));
  const fullLengthSpans = [...fullLength]
    .filter((camera) => !stagingCameraOnAirThroughout(staging, camera))
    .map((camera) => ({ camera, startFrame: 0, endFrame: staging.frameCount }));
  const extraCoverageSpans = stagingCameraRuns(staging)
    .filter((run) => run.extra.length > 0 && !fullLength.has(run.camera))
    .map(({ camera, startFrame, endFrame }) => ({ camera, startFrame, endFrame }));
  return [...fullLengthSpans, ...extraCoverageSpans]
    .sort((a, b) => a.startFrame - b.startFrame || order.get(a.camera)! - order.get(b.camera)!);
}

/** Every frame one recording renders: the cut's and each coverage span's. */
export function stagingRecordingFrameCount(staging: CutsAndCoverage): number {
  return stagingCoverageSpans(staging).reduce((total, span) => total + span.endFrame - span.startFrame, staging.frameCount);
}

/** Merges spans that overlap or touch, sorted by start. */
export function mergeSpans(spans: readonly FrameSpan[]): FrameSpan[] {
  const sorted = [...spans].sort((a, b) => a.startFrame - b.startFrame);
  const merged: FrameSpan[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last && span.startFrame <= last.endFrame) {
      last.endFrame = Math.max(last.endFrame, span.endFrame);
    } else {
      merged.push({ startFrame: span.startFrame, endFrame: span.endFrame });
    }
  }
  return merged;
}

/** The parts of `span` that none of the sorted, separate `holes` cover. */
export function subtractSpans(span: FrameSpan, holes: readonly FrameSpan[]): FrameSpan[] {
  const parts: FrameSpan[] = [];
  let cursor = span.startFrame;
  for (const hole of holes) {
    if (hole.startFrame > cursor) {
      parts.push({ startFrame: cursor, endFrame: Math.min(hole.startFrame, span.endFrame) });
    }
    cursor = Math.max(cursor, hole.endFrame);
  }
  if (cursor < span.endFrame) {
    parts.push({ startFrame: cursor, endFrame: span.endFrame });
  }
  return parts.filter((part) => part.endFrame > part.startFrame);
}
