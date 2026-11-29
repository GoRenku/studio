import {
  GENERATION_TYPES,
  GENERATION_TYPE_SLUGS,
  type GenerationType,
} from '@gorenku/studio-core/client';
import { describeRouteChoice } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { GenerationCommandInput } from './command.js';
import { createProviderComposition } from '../../runtime-composition/provider-composition.js';
import { parseGenerationPurpose } from '../media-purpose.js';
import { requiredFlag } from '../structured-command.js';

/** The provider and model choices of one generation type, for hosts that ask the user without a panel. */
export async function showGenerationRouteOptions(input: GenerationCommandInput) {
  const file = Array.isArray(input.flags.file) ? input.flags.file.at(-1) : input.flags.file;
  const { options } = await describeRouteChoice({
    projectName: requiredFlag(input.flags.project, '--project'),
    purpose: parseGenerationPurpose(requiredFlag(input.flags.purpose, '--purpose')),
    generationType: parseGenerationType(requiredFlag(input.flags.generationType, '--type')),
    defaultModelList: requiredFlag(file, '--file'),
    suggested: parseSuggestion(input.flags.provider, input.flags.model),
    homeDir: input.runtime.homeDir,
    aiApp: input.runtime.aiApp ?? null,
    providerAvailability: createProviderComposition({
      homeDir: input.runtime.homeDir,
      mediaEngine: input.runtime.mediaEngine,
      providerCatalog: input.runtime.providerCatalog,
    }).providerAvailability,
  });
  return options;
}

function parseGenerationType(value: string): GenerationType {
  const generationType = GENERATION_TYPES.find((candidate) => GENERATION_TYPE_SLUGS[candidate] === value);
  if (!generationType) {
    const accepted = GENERATION_TYPES.map((candidate) => GENERATION_TYPE_SLUGS[candidate]).join(', ');
    throw new StructuredError({ code: 'CLI175', message: `Unknown generation type: ${value}. Use one of: ${accepted}.` });
  }
  return generationType;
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
