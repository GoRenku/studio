import type {
  GenerationWorkflowPolicy,
  ProjectSettingsDocument,
} from '../../client/project-settings.js';
import type { MediaPurpose } from '../../client/media-attachments.js';
import { MEDIA_PURPOSE_GENERATION_TYPES } from '../../client/generation-types.js';
import type { RenkuConfig } from '../config/document.js';

export function resolveGenerationWorkflowPolicy(input: {
  settings: ProjectSettingsDocument;
  purpose: MediaPurpose;
  codexPluginInstalled: boolean;
  config: Pick<RenkuConfig, 'codexGenerationReviewDisplayMode'>;
}): GenerationWorkflowPolicy {
  const generationType = MEDIA_PURPOSE_GENERATION_TYPES[input.purpose];
  const settings = input.settings.generation[generationType];
  return {
    codexPluginInstalled: input.codexPluginInstalled,
    codexGenerationReviewDisplayMode: input.config.codexGenerationReviewDisplayMode,
    enableProviderPromptExpansion:
      input.settings.generation.enableProviderPromptExpansion,
    generationType,
    provider: settings.provider,
    model: settings.model,
    chooseRouteBeforeGenerating: settings.chooseRouteBeforeGenerating,
    askBeforeGenerating: settings.askBeforeGenerating,
    concurrencyLimit: effectiveConcurrencyLimit(settings),
  };
}

function effectiveConcurrencyLimit(generationType: {
  runGenerationsConcurrently: boolean;
  maxConcurrentGenerations: number;
}): number {
  return generationType.runGenerationsConcurrently ? generationType.maxConcurrentGenerations : 1;
}
