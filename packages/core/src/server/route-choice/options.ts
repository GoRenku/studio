import { StructuredError } from '@gorenku/studio-diagnostics';
import type { DefaultModelListEntry } from '../../client/default-models.js';
import { HOST_GENERATION_PROVIDER } from '../../client/generation-types.js';
import type { GenerationTypeSettings } from '../../client/project-settings.js';
import type { ProviderAvailability } from '../../client/provider-availability.js';
import type { RouteChoiceProviderOption, RouteChoiceSelection } from '../../client/route-choice.js';

/**
 * Builds the provider and model options of one generation type from the Skill's Default Model List.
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

/**
 * The agent's suggestion, then the Project's saved choice; otherwise nothing.
 * Core picks no provider itself: when nothing is saved, the Skill suggests one.
 */
export function preselectRoute(
  providers: RouteChoiceProviderOption[],
  generationType: GenerationTypeSettings,
  suggested: RouteChoiceSelection | undefined,
): RouteChoiceSelection | null {
  if (suggested && isOffered(providers, suggested)) {
    return suggested;
  }
  const generationTypeProvider = providers.find((option) => option.provider === generationType.provider && option.available);
  if (generationTypeProvider) {
    const saved = generationType.model && generationTypeProvider.models.find((model) => model.key === generationType.model?.key);
    return { provider: generationTypeProvider.provider, model: (saved || defaultModel(generationTypeProvider)).key };
  }
  return null;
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
