import type { ShotPlanClips } from './shot-plan-clips.js';
import type { AssetFile } from './asset-files.js';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ShotPlanProjectInput } from './shot-plans.js';

export interface ReadShotPlanPrevisInput extends ShotPlanProjectInput {
  shotPlanId: string;
}

/** Reads every Previs revision of the plan, or one: its id, or `latest`. */
export interface ReadShotPlanPrevisRevisionsInput extends ReadShotPlanPrevisInput {
  revision?: string;
}

export interface RegisterShotPlanPrevisInput extends ReadShotPlanPrevisInput {
  sourceDirectory: string;
  renderPath: string;
  title?: string;
}

export interface PrevisFrameRate { numerator: number; denominator: number }
export interface PrevisShotSegment { id: string; startFrame: number; label: string }
export interface PrevisSubject { key: string; label: string; color: string }
export interface PrevisDialogueAudio { assetFileId: string; offsetSeconds?: number }
export type PrevisCue =
  | { id: string; kind: 'dialogue'; startFrame: number; endFrame?: number; speaker: string; text: string; audio?: PrevisDialogueAudio }
  | { id: string; kind: 'action'; startFrame: number; subject?: string; text: string }
  | { id: string; kind: 'camera'; startFrame: number; text: string };

export interface PrevisPlayback {
  frameRate: PrevisFrameRate;
  frameCount: number;
  segments: PrevisShotSegment[];
  subjects: PrevisSubject[];
  cues: PrevisCue[];
}

/** A video of one camera, recorded with a staging revision for a run with extra coverage. */
export interface PrevisCoverageVideo {
  id: string;
  cameraKey: string;
  cameraLabel: string;
  startFrame: number;
  /** Exclusive. */
  endFrame: number;
  video: AssetFile | null;
}

export interface PrevisRevision {
  id: string;
  number: number;
  sourceDirectory: string;
  createdAt: string;
  /** The video filmed through the cuts. */
  render: AssetFile | null;
  coverageVideos: PrevisCoverageVideo[];
  description: string | null;
  playback: PrevisPlayback | null;
  clips: ShotPlanClips;
  warnings: DiagnosticIssue[];
}

export interface ShotPlanPrevisReport {
  project: { projectName: string; projectFolder: string };
  shotPlanId: string;
  sourceDirectory: string;
  revisions: PrevisRevision[];
  resourceKeys: string[];
}
