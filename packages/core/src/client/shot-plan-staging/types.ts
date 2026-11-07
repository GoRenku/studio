import type { LocationSetLayout } from '../location-set-layouts/types.js';
import type { SetBlock, StageFloorPoint, StagePoint3 } from '../set-blocks/types.js';
import type { CastStandIn, PropStandIn } from '../stand-ins/types.js';

export type StagingBodyPose = 'stand' | 'sit' | 'kneel';
export type StagingTorsoPose = 'upright' | 'lean';
export type StagingArmsPose = 'rest' | 'point' | 'reach' | 'raiseArm' | 'gesture' | 'working';

/** A Cast Member or an extra in this staging. */
export type StagingFigureRef =
  | { kind: 'cast'; castMemberId: string }
  | { kind: 'extra'; key: string };

/** Anything in this staging a figure can look at or turn to. */
export type StagingTargetRef =
  | StagingFigureRef
  | { kind: 'prop'; propId: string }
  | { kind: 'dressing'; key: string }
  | { kind: 'camera'; key: string };

/**
 * A figure's mark. `position` is an arrival: the figure walks from its previous
 * position mark and arrives at this frame. Every other field starts at this
 * frame and blends over `blendFrames`.
 */
export interface StagingFigureMark {
  id: string;
  frame: number;
  position?: StageFloorPoint;
  /** Facing in degrees, counterclockwise seen from above: 0 faces north (-z), 90 west (-x), -90 east (+x). */
  facing?: number;
  turnTo?: StagingTargetRef;
  body?: StagingBodyPose;
  torso?: StagingTorsoPose;
  arms?: StagingArmsPose;
  /** `null` stops looking at anything. */
  lookAt?: StagingTargetRef | null;
  blendFrames?: number;
  /** Direction note shown on the Previs timeline. Never interpreted. */
  cue?: string;
}

export interface StagingCastMember {
  castMemberId: string;
  marks: StagingFigureMark[];
}

/** A background figure that belongs to this staging only. */
export interface StagingExtra {
  key: string;
  label: string;
  standIn: CastStandIn;
  marks: StagingFigureMark[];
}

/** A mark of a prop or dressing piece. `position` and `yaw` are arrivals. */
export interface StagingObjectMark {
  id: string;
  frame: number;
  position?: StagePoint3;
  yaw?: number;
  /** Image cards only: 0 rolled up, 1 fully open. */
  unroll?: number;
  cue?: string;
}

export interface StagingProp {
  propId: string;
  marks: StagingObjectMark[];
}

export type StagingCardEdge = 'north' | 'south' | 'east' | 'west';

/** A flat image lying in the set, such as a drawing on a table. */
export interface StagingImageCard {
  assetFileId: string;
  /** Width and depth in metres. */
  size: [number, number];
  /** The edge the card unrolls from. */
  unrollFrom: StagingCardEdge;
}

/** Set dressing that belongs to this staging only: block shapes or one image card. */
export interface StagingDressing {
  key: string;
  label: string;
  blocks?: SetBlock[];
  imageCard?: StagingImageCard;
  marks: StagingObjectMark[];
}

/** A camera mark of a fixed camera. Position, aim and lens are arrivals. */
export interface StagingCameraMark {
  id: string;
  frame: number;
  position?: StagePoint3;
  aim?: StagePoint3;
  lens?: number;
  cue?: string;
}

export type StagingCameraPlacement =
  | { kind: 'fixed'; position: StagePoint3; aim: StagePoint3 }
  | {
      kind: 'follow';
      subjects: StagingFigureRef[];
      /** The direction the camera looks, in degrees counterclockwise seen from above; 0 looks north (-z). */
      heading: number;
      distance: number;
      height: number;
      aimHeight: number;
      lookAhead: number;
    };

export interface StagingCamera {
  key: string;
  label: string;
  /** Focal length in millimetres on a 36 mm wide sensor. */
  lens: number;
  placement: StagingCameraPlacement;
  marks: StagingCameraMark[];
}

/** From this frame the recording shows `camera`. */
export interface StagingCut {
  id: string;
  frame: number;
  camera: string;
  label?: string;
}

export interface StagingDialogueAudio {
  assetFileId: string;
  offsetSeconds?: number;
}

export interface StagingDialogueLine {
  id: string;
  speaker: StagingFigureRef;
  startFrame: number;
  endFrame: number;
  /** The line as written. Never interpreted. */
  text: string;
  audio?: StagingDialogueAudio;
}

/** The direction of one staging Shot Plan. */
export interface ShotPlanStaging {
  frameRate: { numerator: number; denominator: number };
  frameCount: number;
  output: { width: number; height: number };
  locationId: string | null;
  cast: StagingCastMember[];
  extras: StagingExtra[];
  props: StagingProp[];
  dressing: StagingDressing[];
  cameras: StagingCamera[];
  cuts: StagingCut[];
  dialogue: StagingDialogueLine[];
  /** Markdown saved with each recorded revision. Never interpreted. */
  description: string;
}

export interface ResolvedStagingAssetFile {
  assetFileId: string;
  mediaKind: 'image' | 'audio';
  projectRelativePath: string;
  mimeType: string | null;
}

/**
 * A staging with every shared document it uses, exactly as the renderer needs
 * it. A recorded revision keeps this as `staging.json`.
 */
export interface ResolvedStaging {
  version: number;
  staging: ShotPlanStaging;
  /** Shared documents carry their own versions for edits made from the staging view. */
  location: { locationId: string; name: string; version: number; layout: LocationSetLayout } | null;
  castStandIns: Array<{ castMemberId: string; name: string; version: number; standIn: CastStandIn }>;
  propStandIns: Array<{ propId: string; name: string; version: number; standIn: PropStandIn }>;
  assetFiles: ResolvedStagingAssetFile[];
}

export interface ReadShotPlanStagingInput {
  projectName?: string;
  homeDir?: string;
  shotPlanId: string;
}

export interface WriteShotPlanStagingInput extends ReadShotPlanStagingInput {
  /** The version the new staging was based on; `null` when the plan has no staging yet. */
  expectedVersion: number | null;
  staging: ShotPlanStaging;
  filePath?: string;
}

export interface RecordShotPlanStagingInput extends ReadShotPlanStagingInput {
  /**
   * The `resolvedHash` of the report the video was rendered from. A recording
   * is refused when the staging or any shared set or stand-in changed since.
   */
  resolvedHash: string;
  /** The rendered MP4. */
  video: Uint8Array;
}

export interface ShotPlanStagingReport {
  project: { id: string; projectName: string };
  shotPlanId: string;
  sceneId: string;
  title: string;
  /** `null` until the plan has a staging. */
  staging: ResolvedStaging | null;
  /** Fingerprint of `staging`; a recording must send it back. */
  resolvedHash: string | null;
  nextRevisionNumber: number;
  resourceKeys: string[];
}

export interface ShotPlanStagingRecordingReport {
  project: { id: string; projectName: string };
  shotPlanId: string;
  revision: { id: string; number: number; assetFileId: string; renderPath: string; sourceDirectory: string };
  segmentCount: number;
  cueCount: number;
  resourceKeys: string[];
}
