import type { CastingSettings } from './casting/model.js';
import type { GenerationType } from './generation-types.js';

export const STUDIO_PROJECT_SETTINGS_RESOURCE_KEY = 'project-settings' as const;

export interface ProjectSettingsDocument {
  version: 10;
  screenplayImport: {
    createContinuitySubjects: boolean;
    generateContinuityImages: boolean;
    runScreenplayAnalysis: boolean;
    generateSceneBeats: boolean;
    generateBeatStoryboardImages: boolean;
  };
  generation: ProjectGenerationSettings;
  /** Models and counts that pre-fill the Casting Round panel. */
  casting: CastingSettings;
}

export interface ProjectGenerationSettings {
  enableProviderPromptExpansion: boolean;
  image: GenerationTypeSettings;
  imageEdit: GenerationTypeSettings;
  video: GenerationTypeSettings;
  audio: GenerationTypeSettings;
}

export interface GenerationTypeSettings {
  /**
   * Opaque kebab-case provider id, or null while none is chosen. A generation
   * type without a provider keeps Choose Provider and Model Each Time on, so
   * its first generation asks.
   */
  provider: string | null;
  /** Null means the Skill's recommendation for the provider. */
  model: GenerationTypeModel | null;
  chooseRouteBeforeGenerating: boolean;
  askBeforeGenerating: boolean;
  runGenerationsConcurrently: boolean;
  maxConcurrentGenerations: number;
}

export interface GenerationTypeModel {
  /** Skill model guide key, such as a model family. */
  key: string;
  /** Display name from the Default Model List. */
  name: string;
}

export interface UpdateGenerationTypeSettingsChange {
  generationType: GenerationType;
  provider?: string;
  model?: GenerationTypeModel | null;
  chooseRouteBeforeGenerating?: boolean;
  askBeforeGenerating?: boolean;
}

export interface ProjectSettingsResource {
  project: {
    name: string;
    id: string;
  };
  settings: ProjectSettingsDocument;
}

export interface ProjectSettingsMutationReport {
  resource: ProjectSettingsResource;
  resourceKeys: string[];
}

export type CodexGenerationReviewDisplayMode = 'inline' | 'fullscreen';

export interface GenerationWorkflowPolicy {
  codexPluginInstalled: boolean;
  codexGenerationReviewDisplayMode: CodexGenerationReviewDisplayMode;
  enableProviderPromptExpansion: boolean;
  generationType: GenerationType;
  /** Null while the Project has no provider for this generation type; the generation then asks. */
  provider: string | null;
  model: GenerationTypeModel | null;
  chooseRouteBeforeGenerating: boolean;
  askBeforeGenerating: boolean;
  concurrencyLimit: number;
}
