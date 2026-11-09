import type {
  ResolvedStaging,
  StagePoint3,
  StagingCamera,
  StagingObjectMark,
  StagingTargetRef,
} from '@gorenku/studio-core/client';
import { createFigureMotion, type FigureMotion, type FigurePose, type TargetLocator } from './figure-motion';
import { DEGREES, sampleArrivals, type ArrivalKey } from './motion-math';
import { figureKey, stageFigures, stageObjects, targetKey } from './staging-entities';

export interface ObjectPose {
  position: StagePoint3;
  /** Radians, counterclockwise seen from above. */
  yaw: number;
  /** Image cards: 0 rolled up, 1 open. */
  unroll: number;
}

export interface CameraPose {
  position: StagePoint3;
  aim: StagePoint3;
  lens: number;
}

/** The whole stage at one frame. */
export interface StagingFrameState {
  frame: number;
  figures: Map<string, FigurePose>;
  objects: Map<string, ObjectPose>;
  cameras: Map<string, CameraPose>;
  /** The camera the recording shows at this frame. */
  cutCamera: string;
  /** Figures whose line plays at this frame. */
  speaking: Set<string>;
}

export interface StagingEvaluator {
  evaluate(frame: number): StagingFrameState;
  cameraPose(cameraKey: string, frame: number): CameraPose;
  cutAt(frame: number): string;
}

type EvaluatedStaging = Pick<ResolvedStaging, 'staging' | 'castStandIns' | 'propStandIns'>;

/** Builds the frame-to-stage function one renderer and one recorder share. */
export function createStagingEvaluator(resolved: EvaluatedStaging): StagingEvaluator {
  const { staging } = resolved;
  const figures = new Map<string, FigureMotion>(
    stageFigures(resolved).map((figure) => [figure.key, createFigureMotion(figure, staging.frameRate)]),
  );
  const objects = new Map(stageObjects(resolved).map((entry) => [entry.key, objectTracks(entry.marks)]));
  const cameras = new Map(staging.cameras.map((camera) => [camera.key, camera]));
  const fixedTracks = new Map(staging.cameras.flatMap((camera) =>
    camera.placement.kind === 'fixed' ? [[camera.key, buildFixedCameraTracks(camera)] as const] : []));

  const objectPose = (key: string, frame: number): ObjectPose | null => {
    const tracks = objects.get(key);
    return tracks ? sampleObject(tracks, frame) : null;
  };

  function cameraPose(cameraKey: string, frame: number): CameraPose {
    const camera = cameras.get(cameraKey)!;
    if (camera.placement.kind === 'fixed') {
      return sampleFixedCamera(fixedTracks.get(cameraKey)!, frame);
    }
    const { subjects, heading, distance, height, aimHeight, lookAhead } = camera.placement;
    let x = 0;
    let z = 0;
    for (const subject of subjects) {
      const base = figures.get(figureKey(subject))!.base(frame);
      x += base.x;
      z += base.z;
    }
    x /= subjects.length;
    z /= subjects.length;
    const forwardX = -Math.sin(heading * DEGREES);
    const forwardZ = -Math.cos(heading * DEGREES);
    return {
      position: [x - forwardX * distance, height, z - forwardZ * distance],
      aim: [x + forwardX * lookAhead, aimHeight, z + forwardZ * lookAhead],
      lens: camera.lens,
    };
  }

  const locate: TargetLocator = (ref: StagingTargetRef, frame: number) => {
    const key = targetKey(ref);
    if (ref.kind === 'cast' || ref.kind === 'extra') {
      const base = figures.get(key)?.base(frame);
      return base ? { x: base.x, y: base.eyeY, z: base.z } : null;
    }
    if (ref.kind === 'camera') {
      const pose = cameras.has(ref.key) ? cameraPose(ref.key, frame) : null;
      return pose ? { x: pose.position[0], y: pose.position[1], z: pose.position[2] } : null;
    }
    const pose = objectPose(key, frame);
    return pose ? { x: pose.position[0], y: pose.position[1], z: pose.position[2] } : null;
  };

  function cutAt(frame: number): string {
    let camera = staging.cuts[0]!.camera;
    for (const cut of staging.cuts) {
      if (cut.frame > frame) break;
      camera = cut.camera;
    }
    return camera;
  }

  function evaluate(frame: number): StagingFrameState {
    const speaking = new Set(staging.dialogue
      .filter((line) => frame >= line.startFrame && frame < line.endFrame)
      .map((line) => figureKey(line.speaker)));
    return {
      frame,
      figures: new Map([...figures].map(([key, motion]) => [key, motion.pose(frame, locate, speaking.has(key))])),
      objects: new Map([...objects.keys()].map((key) => [key, objectPose(key, frame)!])),
      cameras: new Map(staging.cameras.map((camera) => [camera.key, cameraPose(camera.key, frame)])),
      cutCamera: cutAt(frame),
      speaking,
    };
  }

  return { evaluate, cameraPose, cutAt };
}

interface ObjectTracks {
  position: ArrivalKey<number[]>[];
  yaw: ArrivalKey<number[]>[];
  unroll: ArrivalKey<number[]>[];
}

function objectTracks(marks: StagingObjectMark[]): ObjectTracks {
  const keys = (field: 'position' | 'yaw' | 'unroll') => marks.flatMap((mark): ArrivalKey<number[]>[] => {
    const value = mark[field];
    if (value === undefined) return [];
    return [{ frame: mark.frame, value: Array.isArray(value) ? [...value] : [value] }];
  });
  const yaw = keys('yaw');
  return {
    position: keys('position'),
    // An object starts unturned; a later yaw mark turns it.
    yaw: yaw[0]?.frame === 0 ? yaw : [{ frame: 0, value: [0] }, ...yaw],
    unroll: keys('unroll'),
  };
}

function sampleObject(tracks: ObjectTracks, frame: number): ObjectPose {
  return {
    position: sampleArrivals(tracks.position, frame) as StagePoint3,
    yaw: sampleArrivals(tracks.yaw, frame)[0]! * DEGREES,
    unroll: tracks.unroll.length ? sampleArrivals(tracks.unroll, frame)[0]! : 1,
  };
}

/** Where a fixed camera stands, aims and how long its lens is at a frame. */
export function fixedCameraPose(camera: StagingCamera, frame: number): CameraPose {
  return sampleFixedCamera(buildFixedCameraTracks(camera), frame);
}

type FixedCameraTracks = Record<'position' | 'aim' | 'lens', ArrivalKey<number[]>[]>;

function sampleFixedCamera(tracks: FixedCameraTracks, frame: number): CameraPose {
  return {
    position: sampleArrivals(tracks.position, frame) as StagePoint3,
    aim: sampleArrivals(tracks.aim, frame) as StagePoint3,
    lens: sampleArrivals(tracks.lens, frame)[0]!,
  };
}

/** A fixed camera starts at its placement; camera marks are arrivals per field. */
function buildFixedCameraTracks(camera: StagingCamera): FixedCameraTracks {
  if (camera.placement.kind !== 'fixed') throw new TypeError('Only fixed cameras have camera marks.');
  const track = (start: number[], field: 'position' | 'aim' | 'lens'): ArrivalKey<number[]>[] => {
    const keys = camera.marks.flatMap((mark): ArrivalKey<number[]>[] => {
      const value = mark[field];
      if (value === undefined) return [];
      return [{ frame: mark.frame, value: Array.isArray(value) ? [...value] : [value] }];
    });
    return keys[0]?.frame === 0 ? keys : [{ frame: 0, value: start }, ...keys];
  };
  return {
    position: track([...camera.placement.position], 'position'),
    aim: track([...camera.placement.aim], 'aim'),
    lens: track([camera.lens], 'lens'),
  };
}
