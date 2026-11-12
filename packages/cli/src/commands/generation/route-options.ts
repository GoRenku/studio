import {
  GENERATION_LANES,
  GENERATION_LANE_SLUGS,
  type GenerationLane,
} from '@gorenku/studio-core/client';
import { describeRouteChoice } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { GenerationCommandInput } from './command.js';
import { createProviderAvailabilityReader } from '../../runtime-composition/provider-availability.js';
import { parseGenerationPurpose } from '../media-purpose.js';
import { requiredFlag } from '../structured-command.js';

/** The provider and model choices of one lane, for hosts that ask the user without a panel. */
export async function showGenerationRouteOptions(input: GenerationCommandInput) {
  const file = Array.isArray(input.flags.file) ? input.flags.file.at(-1) : input.flags.file;
  const { options } = await describeRouteChoice({
    projectName: requiredFlag(input.flags.project, '--project'),
    purpose: parseGenerationPurpose(requiredFlag(input.flags.purpose, '--purpose')),
    lane: parseLane(requiredFlag(input.flags.lane, '--lane')),
    defaultModelList: requiredFlag(file, '--file'),
    suggested: parseSuggestion(input.flags.provider, input.flags.model),
    homeDir: input.runtime.homeDir,
    providerAvailability: createProviderAvailabilityReader({ homeDir: input.runtime.homeDir, mediaEngine: input.runtime.mediaEngine }),
  });
  return options;
}

function parseLane(value: string): GenerationLane {
  const lane = GENERATION_LANES.find((candidate) => GENERATION_LANE_SLUGS[candidate] === value);
  if (!lane) {
    const accepted = GENERATION_LANES.map((candidate) => GENERATION_LANE_SLUGS[candidate]).join(', ');
    throw new StructuredError({ code: 'CLI175', message: `Unknown generation lane: ${value}. Use one of: ${accepted}.` });
  }
  return lane;
}

function parseSuggestion(provider: string | undefined, model: string | undefined) {
  if (provider === undefined && model === undefined) {
    return undefined;
  }
  if (!provider || !model) {
    throw new StructuredError({ code: 'CLI176', message: 'Pass --provider and --model together to suggest a route.' });
  }
  return { provider, model };
}
