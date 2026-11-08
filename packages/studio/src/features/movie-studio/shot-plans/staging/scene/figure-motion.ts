import type {
  StageFloorPoint,
  StagingArmsPose,
  StagingBodyPose,
  StagingFigureMark,
  StagingTargetRef,
  StagingTorsoPose,
} from '@gorenku/studio-core/client';
import {
  DEGREES,
  clamp,
  easeMove,
  headingToward,
  lerp,
  lerpAngle,
  lerpPair,
  seedOf,
  smooth,
  wrapAngle,
} from './motion-math';
import { ARM_POSES, BODY_POSES, eyeHeight, figureDimensions, type FigureDimensions } from './stand-in-poses';
import { defaultBlendFrames, framesToSeconds, type StageFigure } from './staging-entities';

type FrameRate = { numerator: number; denominator: number };
type PositionMark = StagingFigureMark & { position: StageFloorPoint };

/** A point a figure can look at or turn to, at one frame. */
export type TargetLocator = (ref: StagingTargetRef, frame: number) => { x: number; y: number; z: number } | null;

interface Layer<T> {
  from: T;
  to: T;
  amount: number;
}

/** Where a figure stands and how high its pelvis is: what other figures need to look at it. */
export interface FigureBase {
  x: number;
  z: number;
  moving: boolean;
  /** Distance walked so far, for the stride. */
  distance: number;
  /** Metres per second of the current walk. */
  speed: number;
  pelvisY: number;
  eyeY: number;
}

/** Everything the rig needs for one frame. Angles are radians. */
export interface FigurePose extends FigureBase {
  facing: number;
  torso: [number, number, number];
  head: [number, number, number];
  shoulders: [[number, number], [number, number]];
  elbows: [number, number];
  hips: [number, number];
  knees: [number, number];
  body: StagingBodyPose;
  torsoPose: StagingTorsoPose;
  arms: StagingArmsPose;
}

const MOVE_THRESHOLD = 0.05;
const MOVE_TURN_SECONDS = 0.35;
const STRIDE_LENGTH = 0.68;

export interface FigureMotion {
  figure: StageFigure;
  dimensions: FigureDimensions;
  base(frame: number): FigureBase;
  pose(frame: number, locate: TargetLocator, speaking: boolean): FigurePose;
}

/**
 * Motion of one figure: arrival walks between position marks, blended body,
 * torso and arms poses, turns, looks and the talking nod.
 */
export function createFigureMotion(figure: StageFigure, rate: FrameRate): FigureMotion {
  const dimensions = figureDimensions(figure.standIn.height);
  const defaultBlend = defaultBlendFrames(rate);
  const seconds = (frames: number) => framesToSeconds(frames, rate);
  const blendOf = (mark: StagingFigureMark) => Math.max(1, mark.blendFrames ?? defaultBlend);
  const positions = figure.marks.filter((mark): mark is PositionMark => mark.position !== undefined);
  const seed = seedOf(figure.key);
  const turns = figure.marks.filter((mark) => mark.facing !== undefined || mark.turnTo !== undefined);
  const firstTurn = turns[0];
  const facingKeys = buildFacingKeys(turns, positions, blendOf, MOVE_TURN_SECONDS * rate.numerator / rate.denominator);

  function positionAt(frame: number): Pick<FigureBase, 'x' | 'z' | 'moving' | 'distance' | 'speed'> {
    const first = positions[0]!;
    if (frame <= first.frame) {
      return { x: first.position[0], z: first.position[1], moving: false, distance: 0, speed: 0 };
    }
    let walked = 0;
    for (let index = 0; index < positions.length - 1; index += 1) {
      const from = positions[index]!;
      const to = positions[index + 1]!;
      const length = segmentLength(from, to);
      if (frame < to.frame) {
        const joinsPrevious = index > 0 && segmentLength(positions[index - 1]!, from) > MOVE_THRESHOLD;
        const joinsNext = index < positions.length - 2 && segmentLength(to, positions[index + 2]!) > MOVE_THRESHOLD;
        const eased = easeMove((frame - from.frame) / (to.frame - from.frame), !joinsPrevious, !joinsNext);
        return {
          x: lerp(from.position[0], to.position[0], eased),
          z: lerp(from.position[1], to.position[1], eased),
          moving: length > MOVE_THRESHOLD,
          distance: walked + length * eased,
          speed: length / Math.max(0.01, seconds(to.frame - from.frame)),
        };
      }
      walked += length;
    }
    const last = positions[positions.length - 1]!;
    return { x: last.position[0], z: last.position[1], moving: false, distance: walked, speed: 0 };
  }

  /**
   * A field as arrivals: each mark's value is reached at its frame, blending
   * in over the mark's blend time. Omitted initial fields hold their defaults.
   */
  function arrivalLayer<T>(frame: number, sets: (mark: StagingFigureMark) => boolean, value: (mark: StagingFigureMark) => T, fallback: T): Layer<T> {
    let previous: StagingFigureMark | undefined;
    let next: StagingFigureMark | undefined;
    for (const mark of figure.marks) {
      if (!sets(mark)) continue;
      if (mark.frame <= frame) {
        previous = mark;
        continue;
      }
      next = mark;
      break;
    }
    const hold = (held: T): Layer<T> => ({ from: held, to: held, amount: 1 });
    if (!previous && next === figure.marks[0]) return hold(value(next));
    const held = previous ? value(previous) : fallback;
    if (!next) return hold(held);
    const start = Math.max(previous?.frame ?? figure.marks[0]!.frame, next.frame - blendOf(next));
    if (frame <= start) return hold(held);
    return { from: held, to: value(next), amount: smooth((frame - start) / Math.max(1, next.frame - start)) };
  }

  function layer<K extends 'body' | 'torso' | 'arms'>(field: K, frame: number, fallback: NonNullable<StagingFigureMark[K]>): Layer<NonNullable<StagingFigureMark[K]>> {
    return arrivalLayer(frame, (mark) => mark[field] !== undefined, (mark) => mark[field]!, fallback);
  }

  function lookLayer(frame: number): Layer<StagingTargetRef | null> {
    return arrivalLayer(frame, (mark) => mark.lookAt !== undefined, (mark) => mark.lookAt ?? null, null);
  }

  function base(frame: number): FigureBase {
    const position = positionAt(frame);
    const body = layer('body', frame, 'stand');
    const torso = layer('torso', frame, 'upright');
    const from = BODY_POSES[body.from](dimensions);
    const to = BODY_POSES[body.to](dimensions);
    const lean = lerp(torso.from === 'lean' ? 1 : 0, torso.to === 'lean' ? 1 : 0, torso.amount);
    const sit = lerp(body.from === 'sit' ? 1 : 0, body.to === 'sit' ? 1 : 0, body.amount);
    // A seated lean half-rises from the chair.
    const pelvisY = lerp(from.pelvisY, to.pelvisY, body.amount) + 0.14 * lean * sit;
    return { ...position, pelvisY, eyeY: eyeHeight(dimensions, pelvisY) };
  }

  function turnTarget(mark: StagingFigureMark, frame: number, locate: TargetLocator): number {
    const point = mark.turnTo ? locate(mark.turnTo, frame) : null;
    if (!point) return (mark.facing ?? 0) * DEGREES;
    const here = positionAt(frame);
    return headingToward(here.x, here.z, point.x, point.z);
  }

  /**
   * Turns are arrivals like other changes; a walk turns the figure the way it
   * walks as the walk begins. Later turns and walks take over from earlier ones.
   */
  function facingAt(frame: number, locate: TargetLocator): number {
    let facing = firstTurn ? turnTarget(firstTurn, frame, locate) : 0;
    for (const key of facingKeys) {
      if (key.start > frame) break;
      const amount = key.end > key.start ? smooth((frame - key.start) / (key.end - key.start)) : 1;
      const target = key.kind === 'walk' ? key.heading : turnTarget(key.mark, frame, locate);
      facing = lerpAngle(facing, target, amount);
    }
    return facing;
  }

  function lookAngles(ref: StagingTargetRef | null, frame: number, here: FigureBase, facing: number, locate: TargetLocator) {
    const point = ref ? locate(ref, frame) : null;
    if (!point) return { yaw: 0, pitch: -0.04 };
    return {
      yaw: clamp(wrapAngle(headingToward(here.x, here.z, point.x, point.z) - facing), -1.35, 1.35),
      pitch: clamp(Math.atan2(point.y - here.eyeY, Math.hypot(point.x - here.x, point.z - here.z)), -0.75, 0.45),
    };
  }
  function pose(frame: number, locator: TargetLocator, speaking: boolean): FigurePose {
    const here = base(frame);
    const time = seconds(frame);
    const facing = facingAt(frame, locator);
    const look = lookLayer(frame);
    const fromLook = lookAngles(look.from, frame, here, facing, locator);
    const toLook = lookAngles(look.to, frame, here, facing, locator);
    const yaw = lerp(fromLook.yaw, toLook.yaw, look.amount);
    const pitch = lerp(fromLook.pitch, toLook.pitch, look.amount);
    const body = layer('body', frame, 'stand');
    const torso = layer('torso', frame, 'upright');
    const arms = layer('arms', frame, 'rest');
    const fromBody = BODY_POSES[body.from](dimensions);
    const toBody = BODY_POSES[body.to](dimensions);
    const lean = lerp(torso.from === 'lean' ? 1 : 0, torso.to === 'lean' ? 1 : 0, torso.amount);
    const sit = lerp(body.from === 'sit' ? 1 : 0, body.to === 'sit' ? 1 : 0, body.amount);
    let hips = lerpPair(fromBody.hipX, toBody.hipX, body.amount).map((angle) => angle - 0.35 * lean * sit) as [number, number];
    let knees = lerpPair(fromBody.kneeX, toBody.kneeX, body.amount);
    const fromArms = ARM_POSES[arms.from](time, seed);
    const toArms = ARM_POSES[arms.to](time, seed);
    const shoulderX = lerpPair(fromArms.shoulderX, toArms.shoulderX, arms.amount);
    const shoulderZ = lerpPair(fromArms.shoulderZ, toArms.shoulderZ, arms.amount);
    const elbows = lerpPair(fromArms.elbowX, toArms.elbowX, arms.amount);
    let bob = 0;
    if (here.moving && sit < 0.5) {
      const phase = here.distance / STRIDE_LENGTH * Math.PI;
      const stride = clamp(here.speed / 1.1, 0.35, 1);
      hips = [Math.sin(phase) * 0.5 * stride, -Math.sin(phase) * 0.5 * stride];
      knees = [-Math.max(0, -Math.cos(phase)) * 0.7 * stride, -Math.max(0, Math.cos(phase)) * 0.7 * stride];
      if (arms.to === 'rest') {
        shoulderX[0] = -Math.sin(phase) * 0.38 * stride;
        shoulderX[1] = Math.sin(phase) * 0.38 * stride;
      }
      bob = Math.abs(Math.sin(phase)) * 0.025;
    }
    const leanForward = Math.max(0.25, Math.cos(yaw));
    const leanSide = Math.sin(yaw);
    const twist = yaw * 0.28;
    const nod = speaking ? 0.07 * Math.sin(time * 7.3) + 0.03 * Math.sin(time * 3.1) : 0;
    return {
      ...here,
      pelvisY: here.pelvisY + bob,
      facing,
      torso: [-0.42 * lean * leanForward, twist, 0.42 * lean * leanSide * (look.to ? 1 : 0)],
      head: [pitch + 0.4 * lean * leanForward + nod, yaw - twist, 0],
      shoulders: [[shoulderX[0], shoulderZ[0]], [shoulderX[1], shoulderZ[1]]],
      elbows,
      hips,
      knees,
      body: body.amount < 0.5 ? body.from : body.to,
      torsoPose: torso.amount < 0.5 ? torso.from : torso.to,
      arms: arms.amount < 0.5 ? arms.from : arms.to,
    };
  }

  return { figure, dimensions, base, pose };
}

type FacingKey =
  | { start: number; end: number; kind: 'turn'; mark: StagingFigureMark }
  | { start: number; end: number; kind: 'walk'; heading: number };

/** Turn marks blend in before their frame; walks turn the figure as they begin. In start order. */
function buildFacingKeys(
  turns: StagingFigureMark[],
  positions: PositionMark[],
  blendOf: (mark: StagingFigureMark) => number,
  walkTurnFrames: number,
): FacingKey[] {
  const keys: FacingKey[] = turns.map((mark, index) => ({
    start: Math.max(index > 0 ? turns[index - 1]!.frame : -Infinity, mark.frame - blendOf(mark)),
    end: mark.frame,
    kind: 'turn',
    mark,
  }));
  for (let index = 0; index < positions.length - 1; index += 1) {
    const from = positions[index]!;
    const to = positions[index + 1]!;
    if (segmentLength(from, to) > MOVE_THRESHOLD) {
      keys.push({ start: from.frame, end: from.frame + walkTurnFrames, kind: 'walk', heading: headingToward(from.position[0], from.position[1], to.position[0], to.position[1]) });
    }
  }
  return keys.sort((first, second) => first.start - second.start);
}

function segmentLength(from: PositionMark, to: PositionMark): number {
  return Math.hypot(to.position[0] - from.position[0], to.position[1] - from.position[1]);
}
