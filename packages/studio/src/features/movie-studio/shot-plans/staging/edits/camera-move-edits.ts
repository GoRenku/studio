import type { ShotPlanStaging, StagePoint3, StagingCamera } from '@gorenku/studio-core/client';
import { fixedCameraPose, type CameraPose } from '../scene/staging-evaluation';
import { upsertMark } from '../staging-edits';

/** A stretch where a fixed camera glides from one spot to another, from one mark to the next. */
export interface CameraMove {
  startFrame: number;
  endFrame: number;
}

/**
 * Where a fixed camera travels. It starts at its placement; each stretch
 * between that start and a mark, or between two marks, where the view
 * changes is one move.
 */
export function cameraMoves(camera: StagingCamera): CameraMove[] {
  if (camera.placement.kind !== 'fixed') return [];
  const moments = [...new Set([0, ...camera.marks.map((mark) => mark.frame)])].sort((first, second) => first - second);
  const poses = moments.map((frame) => fixedCameraPose(camera, frame));
  return moments.slice(1).flatMap((endFrame, index) =>
    samePose(poses[index]!, poses[index + 1]!) ? [] : [{ startFrame: moments[index]!, endFrame }]);
}

/** The move a camera is making at a frame, if any. */
export function cameraMoveAt(camera: StagingCamera, frame: number): CameraMove | null {
  return cameraMoves(camera).find((move) => move.startFrame <= frame && frame < move.endFrame) ?? null;
}

/** Starts a move at `frame`: the camera holds the view it has there, so a later change travels from here. */
export function startCameraMove(staging: ShotPlanStaging, cameraKey: string, frame: number): ShotPlanStaging {
  return updateFixedCamera(staging, cameraKey, (camera) => ({
    ...camera,
    marks: upsertMark(staging, camera.marks, frame, viewFields(fixedCameraPose(camera, frame)), camera.key),
  }));
}

/**
 * Removes one move: the camera keeps the view it has at the move's start
 * until the next move starts, which now travels from there. Marks left at the
 * end that only hold the view go, and a camera with no move left stands still.
 */
export function removeCameraMove(staging: ShotPlanStaging, cameraKey: string, move: CameraMove): ShotPlanStaging {
  return updateFixedCamera(staging, cameraKey, (camera) => {
    const hold = viewFields(fixedCameraPose(camera, move.startFrame));
    const holdUntil = cameraMoves(camera).find((other) => other.startFrame >= move.endFrame)?.startFrame ?? Number.POSITIVE_INFINITY;
    // Every mark in the held stretch carries the whole view, so no part of it keeps travelling.
    const marks = camera.marks.map((mark) => mark.frame >= move.startFrame && mark.frame <= holdUntil ? { ...mark, ...hold } : mark);
    return settle(dropTrailingHolds({ ...camera, marks }));
  });
}

/** Removes every move; the camera stands still with the view it has at `frame`. */
export function makeCameraStill(staging: ShotPlanStaging, cameraKey: string, frame: number): ShotPlanStaging {
  return updateFixedCamera(staging, cameraKey, (camera) => standStill(camera, fixedCameraPose(camera, frame)));
}

function dropTrailingHolds(camera: StagingCamera): StagingCamera {
  let marks = camera.marks;
  for (let last = marks.at(-1); last && last.frame > 0 && last.cue === undefined; last = marks.at(-1)) {
    const previous = marks.at(-2)?.frame ?? 0;
    if (!samePose(fixedCameraPose({ ...camera, marks }, previous), fixedCameraPose({ ...camera, marks }, last.frame))) break;
    marks = marks.slice(0, -1);
  }
  return { ...camera, marks };
}

function settle(camera: StagingCamera): StagingCamera {
  return cameraMoves(camera).length === 0 ? standStill(camera, fixedCameraPose(camera, 0)) : camera;
}

function standStill(camera: StagingCamera, pose: CameraPose): StagingCamera {
  if (camera.placement.kind !== 'fixed') return camera;
  const view = viewFields(pose);
  return { ...camera, lens: view.lens, placement: { ...camera.placement, position: view.position, aim: view.aim }, marks: [] };
}

function updateFixedCamera(staging: ShotPlanStaging, cameraKey: string, change: (camera: StagingCamera) => StagingCamera): ShotPlanStaging {
  return {
    ...staging,
    cameras: staging.cameras.map((camera) => camera.key === cameraKey && camera.placement.kind === 'fixed' ? change(camera) : camera),
  };
}

function viewFields(pose: CameraPose): { position: StagePoint3; aim: StagePoint3; lens: number } {
  return { position: [...pose.position], aim: [...pose.aim], lens: pose.lens };
}

const SAME = 1e-6;

function samePose(first: CameraPose, second: CameraPose): boolean {
  const near = (a: readonly number[], b: readonly number[]) => a.every((value, axis) => Math.abs(value - b[axis]!) < SAME);
  return near(first.position, second.position) && near(first.aim, second.aim) && Math.abs(first.lens - second.lens) < SAME;
}
