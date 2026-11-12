import { StructuredError } from '@gorenku/studio-diagnostics';
import type { DefaultModelListEntry } from '../../client/default-models.js';
import { HOST_GENERATION_PROVIDER } from '../../client/generation-lanes.js';
import type { GenerationLaneSettings } from '../../client/project-settings.js';
import type { ProviderAvailability } from '../../client/provider-availability.js';
import type { RouteChoiceProviderOption, RouteChoiceSelection } from '../../client/route-choice.js';

/**
 * Builds the provider and model options of one lane from the Skill's Default Model List.
 * Providers keep the list's order; the runtime's provider availability supplies their labels and whether each is available.
 * Codex's built-in generation is left out when the AI app asking is not Codex.
 */
export function routeChoiceProviderOptions(
  entries: DefaultModelListEntry[],
  availability: ProviderAvailability[],
  offersHostProvider: boolean,
): RouteChoiceProviderOption[] {
  const providers = [...new Set(entries.flatMap((entry) => entry.providers.map((offered) => offered.provider)))]
    .filter((provider) => offersHostProvider || provider !== HOST_GENERATION_PROVIDER.provider);
  return providers.map((provider) => {
    const identity = providerIdentity(provider, availability);
    return {
      ...identity,
      models: entries
        .filter((entry) => entry.providers.some((offered) => offered.provider === provider))
        .map((entry) => ({ key: entry.model, name: entry.name, recommended: entry.recommendedFor.includes(provider) })),
    };
  });
}

/** The agent's suggestion, then the lane default, then the first available provider's recommendation. */
export function preselectRoute(
  providers: RouteChoiceProviderOption[],
  lane: GenerationLaneSettings,
  suggested: RouteChoiceSelection | undefined,
): RouteChoiceSelection | null {
  if (suggested && isOffered(providers, suggested)) {
    return suggested;
  }
  const laneProvider = providers.find((option) => option.provider === lane.provider && option.available);
  if (laneProvider) {
    const saved = lane.model && laneProvider.models.find((model) => model.key === lane.model?.key);
    return { provider: laneProvider.provider, model: (saved || defaultModel(laneProvider)).key };
  }
  const first = providers.find((option) => option.available && option.models.length > 0);
  return first ? { provider: first.provider, model: defaultModel(first).key } : null;
}

export function isOffered(providers: RouteChoiceProviderOption[], selection: RouteChoiceSelection): boolean {
  const provider = providers.find((option) => option.provider === selection.provider);
  return Boolean(provider?.available && provider.models.some((model) => model.key === selection.model));
}

function defaultModel(provider: RouteChoiceProviderOption) {
  return provider.models.find((model) => model.recommended) ?? provider.models[0]!;
}

function providerIdentity(provider: string, availability: ProviderAvailability[]): Pick<RouteChoiceProviderOption, 'provider' | 'label' | 'available' | 'reason'> {
  if (provider === HOST_GENERATION_PROVIDER.provider) {
    return { provider, label: HOST_GENERATION_PROVIDER.label, available: true, reason: 'built-in' };
  }
  const known = availability.find((candidate) => candidate.provider === provider);
  if (!known) {
    throw new StructuredError({
      code: 'ROUTE_CHOICE002',
      message: `The Default Model List names provider ${provider}, which this Renku runtime does not know.`,
      suggestion: 'Update Renku and its skills together, then try again.',
    });
  }
  return { provider, label: known.label, available: known.available, reason: known.reason };
}
