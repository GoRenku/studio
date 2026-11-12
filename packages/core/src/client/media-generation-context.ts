import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { AssetFile } from './asset-files.js';
import type { CastMember } from './cast-members.js';
import type { CastCostume, CastingRound, CastLook } from './casting/model.js';
import type { CastVoice } from './cast-voices.js';
import type {
  CastDesignDocument,
  LocationDesignDocument,
  PropDesignDocument,
} from './department-design.js';
import type { Location } from './locations.js';
import type { MediaPurpose, MediaTarget } from './media-attachments.js';
import type { MediaGenerationKind } from './media-generation-review.js';
import type { ProjectLanguage } from './project-languages.js';
import type { GenerationWorkflowPolicy } from './project-settings.js';
import type { Prop } from './props.js';
import type { SceneBeatsRevision } from './scene-beats/index.js';
import type { DialogueTurnRange } from './shot-plan-dialogue-audio.js';
import type { Scene } from './screenplay/index.js';
import type { Shot, ShotPlan, ShotPlanCoveredBeat } from './shot-plans.js';
import type { InspirationFolderWithResolvedPath, Lookbook, LookbookImage, LookbookSheet } from './visual-language.js';

export interface ReadMediaGenerationContextInput {
  projectName?: string;
  homeDir?: string;
  purpose: MediaPurpose;
  target: MediaTarget;
  sceneStoryboardScope?: {
    sceneBeatsRevisionId?: string;
    beatIds: string[];
  };
}

/** Several targets of one purpose read together, each answer kept to the chosen sections. */
export interface ReadMediaGenerationContextsInput extends Omit<ReadMediaGenerationContextInput, 'target'> {
  targets: MediaTarget[];
  /** The sections each answer keeps beside the envelope; unset keeps them all. */
  sections?: MediaGenerationContextSectionName[];
}

export interface MediaGenerationProjectContext {
  projectName: string;
  id: string;
  projectFolder: string;
  title: string;
  aspectRatio: string;
  logline?: string;
  synopsis?: string;
  premise?: string;
  primaryGenre?: string;
  secondaryGenres?: string[];
  tones?: string[];
  themes?: string[];
  languages: ProjectLanguage[];
}

export type MediaGenerationAssetFile = Omit<AssetFile, 'generationProvenance'>;
export type MediaGenerationLookbookImage = Omit<LookbookImage, 'assetFile'> & { assetFileId: string };
export type MediaGenerationLookbookSheet = Omit<LookbookSheet, 'assetFile'> & { assetFileId: string };
export type MediaGenerationCastVoice = Omit<CastVoice, 'sample'> & { sampleAssetFileId: string };
export type MediaGenerationShot = Omit<Shot, 'images'> & { imageAssetFileIds: string[] };
export type MediaGenerationShotPlan = Omit<ShotPlan, 'shots'> & { shots: MediaGenerationShot[] };

export interface MediaGenerationLookbookContext {
  kind: 'production' | 'storyboard';
  lookbook: Lookbook;
  selectedImageId: string | null;
  images: MediaGenerationLookbookImage[];
  sheets: MediaGenerationLookbookSheet[];
}

export interface MediaGenerationOutputGuidance {
  aspectRatio: { value: string; rationale: string } | null;
  quality: { value: 'medium' | 'high'; rationale: string } | null;
}

export interface MediaGenerationSubjectDetails<TDesign> {
  activeDesign: TDesign | null;
  activeDesignId: string | null;
  assetFileIds: string[];
}

export type MediaGenerationCastContext = {
  castMember: CastMember;
} & MediaGenerationSubjectDetails<CastDesignDocument>;
export type MediaGenerationLocationContext = {
  location: Location;
} & MediaGenerationSubjectDetails<LocationDesignDocument>;
export type MediaGenerationPropContext = {
  prop: Prop;
} & MediaGenerationSubjectDetails<PropDesignDocument>;

/** What a Cast Member wears in one scene, from the wardrobe plan. */
export interface MediaGenerationSceneWardrobe {
  look: { id: string; name: string };
  costume: { id: string; name: string; wardrobe: string[]; continuityNotes: string[] } | null;
  /** The Character Sheet picked for the costume. */
  characterSheetAssetFileId: string | null;
}

export type MediaGenerationSceneCastContext = MediaGenerationCastContext & {
  /** Null when the Cast Member has no Look covering this scene. */
  wardrobe: MediaGenerationSceneWardrobe | null;
};

export interface MediaGenerationDialogueTurnContext {
  number: number;
  turnId: string;
  castMemberId: string | null;
  speakerName: string;
  plainText: string;
}

export interface MediaGenerationSceneContext {
  kind: 'scene';
  scene: Scene;
  contextText: string;
  sceneBeatsRevision: SceneBeatsRevision | null;
  selectedBeatIds: string[];
  castMembers: MediaGenerationSceneCastContext[];
  locations: MediaGenerationLocationContext[];
  props: MediaGenerationPropContext[];
  dialogueTurns: MediaGenerationDialogueTurnContext[];
  castVoicesByCastMemberId: Record<string, MediaGenerationCastVoice[]>;
}

export type MediaGenerationTargetContext =
  | { kind: 'project' }
  | { kind: 'assetFile'; assetFileId: string }
  | {
      kind: 'lookbook';
      lookbookId: string;
      sourceInspirationFolders: InspirationFolderWithResolvedPath[];
    }
  | ({ kind: 'castMember'; scenes: Scene[]; voices: MediaGenerationCastVoice[] } & MediaGenerationCastContext)
  | ({ kind: 'castingRound'; round: CastingRound; look: CastLook; looks: CastLook[]; scenes: Scene[] } & MediaGenerationCastContext)
  | ({ kind: 'characterSheetRound'; round: CastingRound; costume: CastCostume; look: CastLook; scenes: Scene[] } & MediaGenerationCastContext)
  | ({ kind: 'location'; scenes: Scene[] } & MediaGenerationLocationContext)
  | ({ kind: 'prop'; scenes: Scene[] } & MediaGenerationPropContext)
  | MediaGenerationSceneContext
  | { kind: 'shot'; shotId: string; shotPlan: MediaGenerationShotPlan; coveredBeats: ShotPlanCoveredBeat[]; sceneContext: MediaGenerationSceneContext }
  | { kind: 'shotPlan'; shotPlan: MediaGenerationShotPlan; coveredBeats: ShotPlanCoveredBeat[]; sceneContext: MediaGenerationSceneContext };

export type MediaGenerationReferenceRole =
  | 'source-image'
  | 'source-video'
  | 'appearance'
  | 'continuity'
  | 'shot-image'
  | 'beat-storyboard'
  | 'first-frame'
  | 'last-frame'
  | 'video-storyboard'
  | 'video-reference'
  | 'voice-sample'
  | 'dialogue-audio';

export interface MediaGenerationReferenceSuggestion {
  id: string;
  role: MediaGenerationReferenceRole;
  subject?: { kind: string; id: string };
  candidates: MediaGenerationReferenceCandidate[];
}

export interface MediaGenerationReferenceCandidate {
  assetFileId: string;
  dialogueTurnRange?: DialogueTurnRange;
  isDisplaySelected: boolean;
  isWorkflowSelected: boolean;
  available: boolean;
}

export interface MediaGenerationContextReport {
  valid: true;
  project: MediaGenerationProjectContext;
  purpose: MediaPurpose;
  target: MediaTarget;
  outputMediaKind: MediaGenerationKind;
  workflowPolicy: GenerationWorkflowPolicy;
  outputGuidance: MediaGenerationOutputGuidance;
  targetContext: MediaGenerationTargetContext;
  visualLanguage: MediaGenerationLookbookContext[];
  assetFiles: MediaGenerationAssetFile[];
  suggestedReferences: MediaGenerationReferenceSuggestion[];
  warnings: DiagnosticIssue[];
  resourceKeys: string[];
}

/** The report keys every context answer keeps, whichever sections are chosen. */
export const MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS = ['valid', 'project', 'purpose', 'target', 'warnings'] as const;

export type MediaGenerationContextEnvelope = Pick<
  MediaGenerationContextReport,
  (typeof MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS)[number]
>;

/**
 * The context's sections, each with the report keys it keeps beside the
 * envelope, in reading order. JSON slicing and the readable output both use
 * this list; every report key outside the envelope belongs to one section.
 */
export const MEDIA_GENERATION_CONTEXT_SECTIONS = {
  'workflow-policy': ['workflowPolicy'],
  'output-guidance': ['outputMediaKind', 'outputGuidance'],
  'target-context': ['targetContext'],
  'visual-language': ['visualLanguage'],
  'reference-suggestions': ['suggestedReferences'],
  media: ['assetFiles'],
  'resource-keys': ['resourceKeys'],
} as const satisfies Record<string, readonly Exclude<keyof MediaGenerationContextReport, keyof MediaGenerationContextEnvelope>[]>;

export type MediaGenerationContextSectionName = keyof typeof MEDIA_GENERATION_CONTEXT_SECTIONS;

/** A context answer: the envelope, plus the keys of the sections chosen. */
export type MediaGenerationContextSlice = MediaGenerationContextEnvelope
  & Partial<Omit<MediaGenerationContextReport, keyof MediaGenerationContextEnvelope>>;

export interface MediaGenerationContextListReport {
  contexts: MediaGenerationContextSlice[];
}
