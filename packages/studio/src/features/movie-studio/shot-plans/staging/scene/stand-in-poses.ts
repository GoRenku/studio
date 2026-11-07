import type { StagingArmsPose, StagingBodyPose } from '@gorenku/studio-core/client';

/** Proportions of a blocky stand-in, scaled from its height. */
export interface FigureDimensions {
  height: number;
  thigh: number;
  shin: number;
  torso: number;
  neck: number;
  head: number;
  shoulderWidth: number;
  hipWidth: number;
  upperArm: number;
  forearm: number;
  armThickness: number;
  legThickness: number;
  depth: number;
  legLength: number;
}

export function figureDimensions(height: number): FigureDimensions {
  const thigh = 0.255 * height;
  const shin = 0.255 * height;
  return {
    height,
    thigh,
    shin,
    torso: 0.3 * height,
    neck: 0.03 * height,
    head: 0.145 * height,
    shoulderWidth: 0.24 * height,
    hipWidth: 0.16 * height,
    upperArm: 0.175 * height,
    forearm: 0.165 * height,
    armThickness: 0.062 * height,
    legThickness: 0.082 * height,
    depth: 0.13 * height,
    legLength: thigh + shin,
  };
}

/** Joint angles in radians, left side first. */
export interface BodyJoints {
  pelvisY: number;
  hipX: [number, number];
  kneeX: [number, number];
}

export interface ArmJoints {
  shoulderX: [number, number];
  shoulderZ: [number, number];
  elbowX: [number, number];
}

/** Seat height of a chair in the sets, in metres. */
const SEAT_HEIGHT = 0.56;

/** One entry per body pose; the vocabulary is closed by the Core schema. */
export const BODY_POSES: Record<StagingBodyPose, (dimensions: FigureDimensions) => BodyJoints> = {
  stand: (d) => ({ pelvisY: d.legLength, hipX: [0, 0], kneeX: [0, 0] }),
  sit: () => ({ pelvisY: SEAT_HEIGHT, hipX: [1.5, 1.5], kneeX: [-1.5, -1.5] }),
  kneel: (d) => ({ pelvisY: d.thigh + 0.05, hipX: [0.05, 0.05], kneeX: [-1.55, -1.55] }),
};

const REST: ArmJoints = { shoulderX: [0, 0], shoulderZ: [-0.07, 0.07], elbowX: [0.12, 0.12] };

/** One entry per arms pose. Gestures move with time; `seed` keeps figures out of step. */
export const ARM_POSES: Record<StagingArmsPose, (seconds: number, seed: number) => ArmJoints> = {
  rest: () => REST,
  point: () => ({ shoulderX: [0, 1.45], shoulderZ: [-0.07, 0.05], elbowX: [0.12, 0.04] }),
  reach: () => ({ shoulderX: [1.05, 1.05], shoulderZ: [0.12, -0.12], elbowX: [0.45, 0.45] }),
  raiseArm: () => ({ shoulderX: [0, 2.85], shoulderZ: [-0.07, 0.15], elbowX: [0.12, 0.15] }),
  gesture: (seconds, seed) => {
    const swing = 0.2 * Math.sin(seconds * 3.1 + seed);
    return { shoulderX: [0, 0.5 + swing * 0.4], shoulderZ: [-0.07, 0.1], elbowX: [0.12, 1.25 + swing] };
  },
  working: (seconds, seed) => {
    const swing = 0.32 * Math.sin(seconds * 5.5 + seed);
    return { shoulderX: [0.75 + swing * 0.3, 0.75 - swing * 0.3], shoulderZ: [0.1, -0.1], elbowX: [1.05 - swing, 1.05 + swing] };
  },
};

/** Height of the eyes above the floor for a given pelvis height. */
export function eyeHeight(dimensions: FigureDimensions, pelvisY: number): number {
  return pelvisY + dimensions.torso + dimensions.neck + dimensions.head * 0.6;
}
