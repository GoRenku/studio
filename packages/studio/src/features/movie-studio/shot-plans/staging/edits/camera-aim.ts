import type { StagePoint3 } from '@gorenku/studio-core/client';
import type { CameraPose } from '../scene/staging-evaluation';

/**
 * A fixed camera's direction the way a tripod head works. Pan is degrees
 * counterclockwise seen from above with 0 facing north (-z), like a figure's
 * facing; tilt is degrees up from level. The staging stores an aim point
 * `distance` metres along that direction.
 */
export interface CameraAim {
  pan: number;
  tilt: number;
  distance: number;
}

/** An aim point closer than this has no reliable direction; a camera then aims this far ahead. */
const DEFAULT_AIM_DISTANCE = 3;
const MIN_AIM_DISTANCE = 0.05;
const DEGREES = Math.PI / 180;

export function cameraAim(pose: Pick<CameraPose, 'position' | 'aim'>): CameraAim {
  const [dx, dy, dz] = [0, 1, 2].map((axis) => pose.aim[axis]! - pose.position[axis]!) as [number, number, number];
  const level = Math.hypot(dx, dz);
  const distance = Math.hypot(level, dy);
  if (distance < MIN_AIM_DISTANCE) return { pan: 0, tilt: 0, distance: DEFAULT_AIM_DISTANCE };
  // Adding 0 turns a negative zero into zero.
  return { pan: Math.atan2(-dx, -dz) / DEGREES + 0, tilt: Math.atan2(dy, level) / DEGREES + 0, distance };
}

/** The aim point for a direction from a position. */
export function aimPoint(position: StagePoint3, aim: CameraAim): StagePoint3 {
  const pan = aim.pan * DEGREES;
  const tilt = aim.tilt * DEGREES;
  const level = Math.cos(tilt) * aim.distance;
  return round([position[0] - Math.sin(pan) * level, position[1] + Math.sin(tilt) * aim.distance, position[2] - Math.cos(pan) * level]);
}

/** Turns the camera left or right; its tilt stays. */
export function withPan(pose: CameraPose, pan: number): Pick<CameraPose, 'aim'> {
  return { aim: aimPoint(pose.position, { ...cameraAim(pose), pan }) };
}

/** Points the camera up or down; its pan stays. */
export function withTilt(pose: CameraPose, tilt: number): Pick<CameraPose, 'aim'> {
  return { aim: aimPoint(pose.position, { ...cameraAim(pose), tilt }) };
}

/** Turns the camera toward a floor point, left or right only. */
export function panToward(pose: CameraPose, floor: { x: number; z: number }): Pick<CameraPose, 'aim'> {
  const pan = Math.atan2(-(floor.x - pose.position[0]), -(floor.z - pose.position[2])) / DEGREES;
  return withPan(pose, Math.round(pan));
}

/** Raises or lowers the camera; it keeps pointing the same way. */
export function atHeight(pose: CameraPose, height: number): Pick<CameraPose, 'position' | 'aim'> {
  return carried(pose, [pose.position[0], height, pose.position[2]]);
}

/** Moves the camera across the floor; it keeps pointing the same way. */
export function movedTo(pose: CameraPose, floor: { x: number; z: number }): Pick<CameraPose, 'position' | 'aim'> {
  return carried(pose, [floor.x, pose.position[1], floor.z]);
}

/** Where a person's eye is; new cameras start here. */
const EYE_HEIGHT = 1.6;
/** A new camera stands at most this far from what the view looks at, so it starts inside the set. */
const MAX_STEP_BACK = 4;

/**
 * A new camera at eye height, standing back from the middle of the 3D view in
 * the direction the view looks from, and aimed at that middle.
 */
export function eyeHeightView(eye: Pick<CameraPose, 'position' | 'aim'>): Pick<CameraPose, 'position' | 'aim'> {
  const [targetX, , targetZ] = eye.aim;
  const awayX = eye.position[0] - targetX;
  const awayZ = eye.position[2] - targetZ;
  const away = Math.hypot(awayX, awayZ);
  // Looking straight down gives no direction to stand back in; stand south of the middle then.
  const [unitX, unitZ] = away > 0.01 ? [awayX / away, awayZ / away] : [0, 1];
  const back = away > 0.01 ? Math.min(away, MAX_STEP_BACK) : MAX_STEP_BACK;
  return { position: round([targetX + unitX * back, EYE_HEIGHT, targetZ + unitZ * back]), aim: round(eye.aim) };
}

function carried(pose: CameraPose, position: StagePoint3): Pick<CameraPose, 'position' | 'aim'> {
  const next = round(position);
  return { position: next, aim: aimPoint(next, cameraAim(pose)) };
}

function round(point: StagePoint3): StagePoint3 {
  return point.map((value) => Math.round(value * 1000) / 1000 + 0) as StagePoint3;
}
