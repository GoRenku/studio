import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { AssetFile } from './asset-files.js';
import type { Beat } from './scene-beats/index.js';

export interface ShotPlanCoverage {
  sceneBeatsRevisionId: string;
  beatIds: string[];
}

export type ShotDepthOfField = 'shallow' | 'deep';

export interface ShotBrief {
  durationSeconds?: number;
  framing?: {
    start?: string;
    end?: string;
  };
  camera?: {
    angle?: string;
  };
  motion?: {
    movement?: string;
  };
  optics?: {
    intent?: string;
    focalLengthMm?: number;
    depthOfField?: ShotDepthOfField;
    focusTarget?: string;
  };
  lighting?: {
    intent?: string;
  };
}

export interface Shot {
  id: string;
  number: string;
  position: number;
  title: string;
  description: string;
  brief: ShotBrief;
  images: AssetFile[];
  selectedImageId: string | null;
}

export type ShotPlanType = 'shot-list' | 'previs';

export interface ShotPlan {
  type: ShotPlanType;
  id: string;
  number: number;
  sceneId: string;
  title: string;
  coverage: ShotPlanCoverage | null;
  shots: Shot[];
  createdAt: string;
  updatedAt: string;
}

export interface ShotInput {
  title: string;
  description: string;
  brief: ShotBrief;
}

export interface ShotPlanProjectInput {
  projectName?: string;
  homeDir?: string;
}

export interface CreateShotPlanInput extends ShotPlanProjectInput {
  type: ShotPlanType;
  sceneId: string;
  title: string;
  coverage: ShotPlanCoverage | null;
  shots: ShotInput[];
}

export interface UpdateShotPlanDetailsInput extends ShotPlanProjectInput {
  shotPlanId: string;
  title: string;
  coverage: ShotPlanCoverage | null;
}

export interface AddShotToPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
  shot: ShotInput;
  placement?: ShotPlacement;
}

export type ShotPlacement =
  | { position: 'start' | 'end' }
  | { position: 'before' | 'after'; shotId: string };

export interface UpdateShotInPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
  shotId: string;
  shot: ShotInput;
}

export interface MoveShotInPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
  shotId: string;
  position: number;
}

export interface RemoveShotFromPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
  shotId: string;
}

export interface DiscardShotImageCandidateInput
  extends ShotPlanProjectInput {
  shotPlanId: string;
  shotId: string;
  assetFileId: string;
}

export interface CopyShotPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
}

export interface ReadShotPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
}

export interface ListSceneShotPlansInput extends ShotPlanProjectInput {
  sceneId: string;
}

export interface DeleteShotPlanInput extends ShotPlanProjectInput {
  shotPlanId: string;
}

export interface ShotPlanCoveredBeat {
  beat: Beat;
  position: number;
  storyboardImage: {
    assetFileId: string;
  } | null;
}

export interface ShotPlanReport {
  valid: true;
  project: {
    projectName: string;
    id: string;
    projectFolder: string;
  };
  shotPlan: ShotPlan;
  coveredBeats: ShotPlanCoveredBeat[];
  warnings: DiagnosticIssue[];
  resourceKeys: string[];
}

export interface ShotPlanListReport {
  valid: true;
  project: ShotPlanReport['project'];
  shotPlans: Array<{
    shotPlan: ShotPlan;
    previsRender: AssetFile | null;
    /** True when this Previs plan is staged in Studio. */
    hasStaging: boolean;
    coveredBeats: ShotPlanCoveredBeat[];
  }>;
  warnings: DiagnosticIssue[];
  resourceKeys: string[];
}

export interface ShotPlanCreateDocument {
  kind: 'shotPlanCreate';
  type: ShotPlanType;
  sceneId: string;
  title: string;
  coverage: ShotPlanCoverage | null;
  shots: ShotInput[];
}

export interface ShotPlanUpdateDocument {
  kind: 'shotPlanUpdate';
  title: string;
  coverage: ShotPlanCoverage | null;
}

export interface ShotDocument extends ShotInput {
  kind: 'shot';
}

export type ShotPlanAuthoringDocument =
  | ShotPlanCreateDocument
  | ShotPlanUpdateDocument
  | ShotDocument;

export interface ShotPlanValidationReport {
  valid: true;
  document: ShotPlanAuthoringDocument;
  warnings: DiagnosticIssue[];
}
