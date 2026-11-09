import type { ShotPlanStaging, StagingCut } from '@gorenku/studio-core/client';
import { uniqueId } from './staging-ids';

/**
 * Cuts to `cameraKey` at `frame`. A cut already at that frame changes its
 * camera and keeps its name.
 */
export function cutToCamera(staging: ShotPlanStaging, cameraKey: string, frame: number): ShotPlanStaging {
  const existing = staging.cuts.find((cut) => cut.frame === frame);
  if (existing) {
    return setCutCamera(staging, existing.id, cameraKey);
  }
  const cut = { id: uniqueId(staging, `cut-${cameraKey}-${frame}`), frame, camera: cameraKey };
  return { ...staging, cuts: [...staging.cuts, cut].sort((first, second) => first.frame - second.frame) };
}

export function setCutCamera(staging: ShotPlanStaging, cutId: string, cameraKey: string): ShotPlanStaging {
  return updateCut(staging, cutId, (cut) => ({ ...cut, camera: cameraKey }));
}

/** Names a cut; an empty name removes it, so the camera's name shows instead. */
export function renameCut(staging: ShotPlanStaging, cutId: string, label: string): ShotPlanStaging {
  const trimmed = label.trim();
  return updateCut(staging, cutId, ({ label: _previous, ...cut }) => trimmed ? { ...cut, label: trimmed } : cut);
}

/**
 * Moves a cut, keeping at least one frame before it and after it. The first
 * cut always stays at frame 0.
 */
export function moveCut(staging: ShotPlanStaging, cutId: string, frame: number): ShotPlanStaging {
  const index = staging.cuts.findIndex((cut) => cut.id === cutId);
  if (index <= 0) return staging;
  const earliest = staging.cuts[index - 1]!.frame + 1;
  const latest = (staging.cuts[index + 1]?.frame ?? staging.frameCount) - 1;
  const clamped = Math.max(earliest, Math.min(latest, Math.round(frame)));
  return updateCut(staging, cutId, (cut) => ({ ...cut, frame: clamped }));
}

/** Deletes a cut; the shot before it runs on. The first cut cannot be deleted. */
export function deleteCut(staging: ShotPlanStaging, cutId: string): ShotPlanStaging {
  return { ...staging, cuts: staging.cuts.filter((cut, index) => index === 0 || cut.id !== cutId) };
}

function updateCut(staging: ShotPlanStaging, cutId: string, change: (cut: StagingCut) => StagingCut): ShotPlanStaging {
  return { ...staging, cuts: staging.cuts.map((cut) => cut.id === cutId ? change(cut) : cut) };
}
