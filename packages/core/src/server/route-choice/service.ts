import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  GENERATION_LANE_LABELS,
  MEDIA_PURPOSE_GENERATION_LANES,
  type GenerationLane,
} from '../../client/generation-lanes.js';
import type { MediaPurpose } from '../../client/media-attachments.js';
import type { RouteChoiceOptions, RouteChoiceSelection } from '../../client/route-choice.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { linkDefaultModelList } from '../default-models/index.js';
import { createProjectDataService } from '../project-data-service.js';
import { readProviderCredentials } from '../provider-credentials/index.js';
import type { StudioProjectRef } from '../studio-coordination/events.js';
import { preselectRoute, routeChoiceProviderOptions } from './options.js';

export interface DescribeRouteChoiceInput extends RenkuConfigPathOptions {
  projectName: string;
  purpose: MediaPurpose;
  lane: GenerationLane;
  /** The Skill's default-models.json; linked before its lane is read. */
  defaultModelList: string;
  suggested?: RouteChoiceSelection;
}

export interface RouteChoiceDescription {
  projectRef: StudioProjectRef;
  options: RouteChoiceOptions;
}

/**
 * The provider and model choices of one lane for one generation: the Default
 * Model List's entries, API key status and the preselected route.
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
  const [settings, models, credentials] = await Promise.all([
    projectData.readProjectSettings({ projectName: projectRef.name, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    linkDefaultModelList({ file: input.defaultModelList, homeDir: input.homeDir, storageRoot: input.storageRoot }),
    readProviderCredentials({ homeDir: input.homeDir }),
  ]);
  const lane = settings.settings.generation[input.lane];
  const providers = routeChoiceProviderOptions(models.lanes[input.lane], credentials.providers);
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
