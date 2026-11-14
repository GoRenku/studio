import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  GENERATION_TYPE_LABELS,
  MEDIA_PURPOSE_GENERATION_TYPES,
  type GenerationType,
} from '../../client/generation-types.js';
import type { MediaPurpose } from '../../client/media-attachments.js';
import type { RouteChoiceOptions, RouteChoiceSelection } from '../../client/route-choice.js';
import type { RenkuAiApp } from '../ai-app.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { linkDefaultModelList } from '../default-models/index.js';
import { createProjectDataService } from '../project-data-service.js';
import type { ProviderAvailabilityReader } from '../provider-availability/index.js';
import type { StudioProjectRef } from '../studio-coordination/events.js';
import { preselectRoute, routeChoiceProviderOptions } from './options.js';

export interface DescribeRouteChoiceInput extends RenkuConfigPathOptions {
  projectName: string;
  purpose: MediaPurpose;
  generationType: GenerationType;
  /** The Skill's default-models.json; linked before its generation type is read. */
  defaultModelList: string;
  suggested?: RouteChoiceSelection;
  /** The edition's provider availability, from its composition root. */
  providerAvailability: ProviderAvailabilityReader;
  /** The AI app the choice is made for, when the runtime knows it (Renku Cloud does); null when it does not. */
  aiApp: RenkuAiApp | null;
}

export interface RouteChoiceDescription {
  projectRef: StudioProjectRef;
  options: RouteChoiceOptions;
}

/**
 * The provider and model choices of one generation type for one generation: the Default
 * Model List's entries, provider availability and the preselected route.
 * In Renku Cloud, Codex's built-in generation is offered only to Codex.
 */
export async function describeRouteChoice(input: DescribeRouteChoiceInput): Promise<RouteChoiceDescription> {
  if (MEDIA_PURPOSE_GENERATION_TYPES[input.purpose] !== input.generationType) {
    throw new StructuredError({
      code: 'ROUTE_CHOICE001',
      message: `${input.purpose} belongs to the ${MEDIA_PURPOSE_GENERATION_TYPES[input.purpose]} generation type, not ${input.generationType}.`,
      suggestion: 'Pass the generation type of the generation context (workflowPolicy.generationType).',
    });
  }
  const projectData = createProjectDataService();
  const projectRef = await projectData.resolveStudioProjectRef({ projectName: input.projectName, homeDir: input.homeDir, storageRoot: input.storageRoot });
  const [settings, models, availability] = await Promise.all([
    projectData.readProjectSettings({ projectName: projectRef.name, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    linkDefaultModelList({ file: input.defaultModelList, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    input.providerAvailability.read(),
  ]);
  const generationType = settings.settings.generation[input.generationType];
  // Codex's built-in generation is offered to Codex, and locally, where the AI app is not known.
  const providers = routeChoiceProviderOptions(models.generationTypes[input.generationType], availability, input.aiApp !== 'other');
  return {
    projectRef,
    options: {
      generationType: input.generationType,
      generationTypeLabel: GENERATION_TYPE_LABELS[input.generationType],
      purpose: input.purpose,
      providers,
      preselected: preselectRoute(providers, generationType, input.suggested),
      chooseRouteBeforeGenerating: generationType.chooseRouteBeforeGenerating,
    },
  };
}
