import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  GENERATION_LANE_LABELS,
  MEDIA_PURPOSE_GENERATION_LANES,
  type GenerationLane,
} from '../../client/generation-lanes.js';
import type { MediaPurpose } from '../../client/media-attachments.js';
import type { RouteChoiceOptions, RouteChoiceSelection } from '../../client/route-choice.js';
import { readRenkuAiApp } from '../ai-app.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { linkDefaultModelList } from '../default-models/index.js';
import { createProjectDataService } from '../project-data-service.js';
import type { ProviderAvailabilityReader } from '../provider-availability/index.js';
import type { StudioProjectRef } from '../studio-coordination/events.js';
import { preselectRoute, routeChoiceProviderOptions } from './options.js';

export interface DescribeRouteChoiceInput extends RenkuConfigPathOptions {
  projectName: string;
  purpose: MediaPurpose;
  lane: GenerationLane;
  /** The Skill's default-models.json; linked before its lane is read. */
  defaultModelList: string;
  suggested?: RouteChoiceSelection;
  /** The edition's provider availability, from its composition root. */
  providerAvailability: ProviderAvailabilityReader;
}

export interface RouteChoiceDescription {
  projectRef: StudioProjectRef;
  options: RouteChoiceOptions;
}

/**
 * The provider and model choices of one lane for one generation: the Default
 * Model List's entries, provider availability and the preselected route.
 * In Renku Cloud, Codex's built-in generation is offered only to Codex.
 */
export async function describeRouteChoice(input: DescribeRouteChoiceInput): Promise<RouteChoiceDescription> {
  if (MEDIA_PURPOSE_GENERATION_LANES[input.purpose] !== input.lane) {
    throw new StructuredError({
      code: 'ROUTE_CHOICE001',
      message: `${input.purpose} belongs to the ${MEDIA_PURPOSE_GENERATION_LANES[input.purpose]} lane, not ${input.lane}.`,
      suggestion: 'Pass the lane of the generation context (workflowPolicy.lane).',
    });
  }
  const projectData = createProjectDataService();
  const projectRef = await projectData.resolveStudioProjectRef({ projectName: input.projectName, homeDir: input.homeDir, storageRoot: input.storageRoot });
  const [settings, models, availability] = await Promise.all([
    projectData.readProjectSettings({ projectName: projectRef.name, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    linkDefaultModelList({ file: input.defaultModelList, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    input.providerAvailability.read(),
  ]);
  const lane = settings.settings.generation[input.lane];
  // Codex's built-in generation is offered to Codex, and locally, where the AI app is not known.
  const providers = routeChoiceProviderOptions(models.lanes[input.lane], availability, readRenkuAiApp() !== 'other');
  return {
    projectRef,
    options: {
      lane: input.lane,
      laneLabel: GENERATION_LANE_LABELS[input.lane],
      purpose: input.purpose,
      providers,
      preselected: preselectRoute(providers, lane, input.suggested),
      chooseRouteBeforeGenerating: lane.chooseRouteBeforeGenerating,
    },
  };
}
