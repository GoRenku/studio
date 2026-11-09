import {
  mergeSpans,
  stagingCameraRuns,
  stagingOnAirSpans,
  subtractSpans,
  type FrameSpan,
  type ShotPlanStaging,
  type StagingCoverage,
} from '@gorenku/studio-core/client';
import { uniqueId } from './staging-ids';

/**
 * Has a camera also film `span`. Stretches of the same camera that overlap or
 * touch are joined, and a stretch the cuts already show is dropped.
 */
export function addCoverage(staging: ShotPlanStaging, cameraKey: string, span: FrameSpan): ShotPlanStaging {
  const startFrame = Math.max(0, Math.round(Math.min(span.startFrame, span.endFrame)));
  const endFrame = Math.min(staging.frameCount, Math.round(Math.max(span.startFrame, span.endFrame)));
  if (endFrame <= startFrame) return staging;
  const added = { id: uniqueId(staging, `coverage-${cameraKey}-${startFrame}`), camera: cameraKey, startFrame, endFrame };
  return normalizeCameraCoverage({ ...staging, coverage: [...(staging.coverage ?? []), added] }, cameraKey);
}

/**
 * Has a camera also film from `frame` up to the next cut, the stretch the
 * edit shows from there.
 */
export function addCoverageFrom(staging: ShotPlanStaging, cameraKey: string, frame: number): ShotPlanStaging {
  const nextCut = staging.cuts.find((cut) => cut.frame > frame)?.frame ?? staging.frameCount;
  return addCoverage(staging, cameraKey, { startFrame: frame, endFrame: nextCut });
}

/** Whether a camera films at a frame, on air or as extra coverage. */
export function filmsAt(staging: ShotPlanStaging, cameraKey: string, frame: number): boolean {
  return stagingCameraRuns(staging).some((run) => run.camera === cameraKey && run.startFrame <= frame && frame < run.endFrame);
}

/**
 * Moves one end of a camera run to `frame`, so the camera films more or
 * less. The end stops at the part the cuts show, which is always filmed.
 */
export function setRunEdge(staging: ShotPlanStaging, cameraKey: string, run: FrameSpan, edge: 'start' | 'end', frame: number): ShotPlanStaging {
  const onAir = cameraOnAir(staging, cameraKey).filter((span) => span.startFrame >= run.startFrame && span.endFrame <= run.endFrame);
  const target = Math.round(frame);
  const next = edge === 'end'
    ? { startFrame: run.startFrame, endFrame: clamp(target, Math.max(run.startFrame + 1, ...onAir.map((span) => span.endFrame)), staging.frameCount) }
    : { startFrame: clamp(target, 0, Math.min(run.endFrame - 1, ...onAir.map((span) => span.startFrame))), endFrame: run.endFrame };
  const coverage = staging.coverage ?? [];
  const inRun = (entry: StagingCoverage) => entry.camera === cameraKey && entry.startFrame < run.endFrame && run.startFrame < entry.endFrame;
  const kept = coverage.filter((entry) => !inRun(entry));
  const id = coverage.find(inRun)?.id ?? uniqueId(staging, `coverage-${cameraKey}-${next.startFrame}`);
  return normalizeCameraCoverage({ ...staging, coverage: [...kept, { id, camera: cameraKey, ...next }] }, cameraKey);
}

/**
 * Slides one stretch of extra coverage by `frames`, keeping its length and
 * keeping it inside the scene. It joins a stretch of the same camera it lands on.
 */
export function slideCoverage(staging: ShotPlanStaging, coverageId: string, frames: number): ShotPlanStaging {
  const coverage = staging.coverage ?? [];
  const entry = coverage.find((candidate) => candidate.id === coverageId);
  if (!entry) return staging;
  const length = entry.endFrame - entry.startFrame;
  const startFrame = clamp(entry.startFrame + Math.round(frames), 0, staging.frameCount - length);
  const moved = { ...entry, startFrame, endFrame: startFrame + length };
  return normalizeCameraCoverage(withCoverage(staging, coverage.map((candidate) => candidate.id === coverageId ? moved : candidate)), entry.camera);
}

export function removeCoverage(staging: ShotPlanStaging, coverageId: string): ShotPlanStaging {
  return withCoverage(staging, (staging.coverage ?? []).filter((entry) => entry.id !== coverageId));
}

/** The stretch of extra coverage a camera has at a frame, if any. */
export function coverageAt(staging: ShotPlanStaging, cameraKey: string, frame: number): StagingCoverage | null {
  return (staging.coverage ?? []).find((entry) => entry.camera === cameraKey && entry.startFrame <= frame && frame < entry.endFrame) ?? null;
}

/** Joins a camera's overlapping or touching stretches and drops those the cuts already show. */
function normalizeCameraCoverage(staging: ShotPlanStaging, cameraKey: string): ShotPlanStaging {
  const coverage = staging.coverage ?? [];
  const own = coverage.filter((entry) => entry.camera === cameraKey).sort((a, b) => a.startFrame - b.startFrame);
  const merged: StagingCoverage[] = [];
  for (const entry of own) {
    const last = merged.at(-1);
    if (last && entry.startFrame <= last.endFrame) {
      merged[merged.length - 1] = { ...last, endFrame: Math.max(last.endFrame, entry.endFrame) };
    } else {
      merged.push({ ...entry });
    }
  }
  const onAir = cameraOnAir(staging, cameraKey);
  const filming = merged.filter((entry) => subtractSpans(entry, onAir.filter((span) => span.endFrame > entry.startFrame && span.startFrame < entry.endFrame)).length > 0);
  return withCoverage(staging, [...coverage.filter((entry) => entry.camera !== cameraKey), ...filming]);
}

function cameraOnAir(staging: ShotPlanStaging, cameraKey: string): FrameSpan[] {
  return mergeSpans(stagingOnAirSpans(staging).filter((span) => span.camera === cameraKey));
}

function withCoverage(staging: ShotPlanStaging, coverage: StagingCoverage[]): ShotPlanStaging {
  const { coverage: _previous, ...rest } = staging;
  return coverage.length > 0 ? { ...rest, coverage } : rest;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
