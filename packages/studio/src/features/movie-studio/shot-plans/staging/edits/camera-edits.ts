import type { ShotPlanStaging, StagePoint3, StagingCamera, StagingTargetRef } from '@gorenku/studio-core/client';
import { uniqueCameraKey } from './staging-ids';

/** Where a new fixed camera stands, where it aims and its lens. */
export interface CameraView {
  position: StagePoint3;
  aim: StagePoint3;
  lens: number;
}

/** What still uses a camera, so it cannot be deleted. */
export interface CameraUses {
  cuts: number;
  looks: number;
}

/** Adds a fixed camera named "Camera N", N being the next number not in use. */
export function addFixedCamera(staging: ShotPlanStaging, view: CameraView): { staging: ShotPlanStaging; cameraKey: string } {
  const labels = new Set(staging.cameras.map((camera) => camera.label));
  let number = staging.cameras.length + 1;
  while (labels.has(`Camera ${number}`)) number += 1;
  return insertCamera(staging, `Camera ${number}`, view);
}

/** Adds a fixed copy of a camera, as it stands at the playhead. */
export function duplicateCamera(staging: ShotPlanStaging, cameraKey: string, view: CameraView): { staging: ShotPlanStaging; cameraKey: string } {
  const source = staging.cameras.find((camera) => camera.key === cameraKey);
  return insertCamera(staging, `${source?.label ?? 'Camera'} copy`, view);
}

export function renameCamera(staging: ShotPlanStaging, cameraKey: string, label: string): ShotPlanStaging {
  const trimmed = label.trim();
  if (!trimmed) return staging;
  return { ...staging, cameras: staging.cameras.map((camera) => camera.key === cameraKey ? { ...camera, label: trimmed } : camera) };
}

export function cameraUses(staging: ShotPlanStaging, cameraKey: string): CameraUses {
  const looksAtCamera = (ref: StagingTargetRef | null | undefined) => ref?.kind === 'camera' && ref.key === cameraKey;
  const marks = [...staging.cast, ...staging.extras].flatMap((figure) => figure.marks);
  return {
    cuts: staging.cuts.filter((cut) => cut.camera === cameraKey).length,
    looks: marks.filter((mark) => looksAtCamera(mark.lookAt) || looksAtCamera(mark.turnTo)).length,
  };
}

/** Turns a camera's full-length video on or off. Off removes the field, as a camera without one is saved. */
export function setCameraFullLength(staging: ShotPlanStaging, cameraKey: string, on: boolean): ShotPlanStaging {
  return {
    ...staging,
    cameras: staging.cameras.map((camera) => {
      if (camera.key !== cameraKey) return camera;
      const { fullLength: _previous, ...rest } = camera;
      return on ? { ...rest, fullLength: true } : rest;
    }),
  };
}

/** Deletes a camera nothing uses, with its extra coverage. */
export function deleteCamera(staging: ShotPlanStaging, cameraKey: string): ShotPlanStaging {
  const uses = cameraUses(staging, cameraKey);
  if (uses.cuts > 0 || uses.looks > 0 || staging.cameras.length <= 1) return staging;
  const { coverage, ...rest } = staging;
  const kept = (coverage ?? []).filter((entry) => entry.camera !== cameraKey);
  return {
    ...rest,
    ...(kept.length > 0 ? { coverage: kept } : {}),
    cameras: staging.cameras.filter((camera) => camera.key !== cameraKey),
  };
}

function insertCamera(staging: ShotPlanStaging, label: string, view: CameraView): { staging: ShotPlanStaging; cameraKey: string } {
  const key = uniqueCameraKey(staging, label);
  const camera: StagingCamera = {
    key,
    label,
    lens: Math.round(view.lens),
    placement: { kind: 'fixed', position: roundPoint(view.position), aim: roundPoint(view.aim) },
    marks: [],
  };
  return { staging: { ...staging, cameras: [...staging.cameras, camera] }, cameraKey: key };
}

function roundPoint(point: StagePoint3): StagePoint3 {
  return point.map((value) => Math.round(value * 100) / 100) as StagePoint3;
}
