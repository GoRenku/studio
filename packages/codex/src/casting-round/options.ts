import {
  HOST_GENERATION_PROVIDER,
  type CastingRoute,
  type DefaultModelListProvider,
  type DefaultModelListEntry,
  type GenerationTypeSettings,
} from '@gorenku/studio-core/client';
import type { ProviderAvailability } from '@gorenku/studio-core/server';
import { castingRoundError } from './diagnostics.js';

/** A provider of an offered model before it is priced. */
export interface CastingRoundProviderRecord {
  provider: string;
  providerLabel: string;
  recommended: boolean;
  /** The Skill's image generation type route on this provider, priced at its defaults. */
  route: string;
  /** The native fields of each detail level on this route, from the Default Model List. */
  detail: NonNullable<DefaultModelListProvider['detail']>;
}

/** An offered model before it is priced. */
export interface CastingRoundOptionRecord {
  model: { key: string; name: string };
  providers: CastingRoundProviderRecord[];
}

/**
 * One option per model with at least one available provider, in the Default
 * Model List order. Providers are ordered so the card opens on the image
 * generation type's provider, then the Skill's recommendation. The edition's provider
 * availability supplies provider labels and whether each is available.
 */
export function castingRoundOptions(
  entries: DefaultModelListEntry[],
  availability: ProviderAvailability[],
  generationTypeProvider: string | null,
): CastingRoundOptionRecord[] {
  return entries.flatMap((entry) => {
    // Core requires detail levels on every image generation type provider entry.
    const providers = entry.providers.flatMap(({ provider, route, detail }) => {
      const identity = providerIdentity(provider, availability);
      return identity.available
        ? [{ provider, providerLabel: identity.label, recommended: entry.recommendedFor.includes(provider), route, detail: detail! }]
        : [];
    });
    const rank = (record: CastingRoundProviderRecord) => {
      if (record.provider === generationTypeProvider) return 0;
      return record.recommended ? 1 : 2;
    };
    const ordered = providers.map((record, index) => ({ record, index }))
      .sort((a, b) => rank(a.record) - rank(b.record) || a.index - b.index)
      .map(({ record }) => record);
    return ordered.length > 0
      ? [{ model: { key: entry.model, name: entry.name }, providers: ordered }]
      : [];
  });
}

/** The offered model and provider a route names, or undefined when the model is not offered on that provider. */
export function findCastingRoundProvider<T extends { model: { key: string }; providers: Array<{ provider: string }> }>(
  options: T[],
  route: { provider: string; model: { key: string } },
): { option: T; provider: T['providers'][number] } | undefined {
  const option = options.find((candidate) => candidate.model.key === route.model.key);
  const provider = option?.providers.find((candidate) => candidate.provider === route.provider);
  return option && provider ? { option, provider } : undefined;
}

/** The agent's suggestion, then the saved defaults, then the image generation type default with the fallback count. */
export function preselectCastingRoutes(
  options: CastingRoundOptionRecord[],
  input: { suggested?: CastingRoute[]; saved: CastingRoute[]; generationType: GenerationTypeSettings; fallbackCount: number },
): CastingRoute[] {
  const suggested = offeredRoutes(options, input.suggested ?? []);
  if (suggested.length > 0) return suggested;
  const saved = offeredRoutes(options, input.saved);
  if (saved.length > 0) return saved;
  const { provider } = input.generationType;
  // A generation type with no provider chosen has no default to preselect.
  if (provider === null) return [];
  const onGenerationType = options.filter((option) => option.providers[0]?.provider === provider);
  const generationTypeOption = (input.generationType.model && onGenerationType.find((option) => option.model.key === input.generationType.model?.key))
    || onGenerationType.find((option) => option.providers[0]?.recommended)
    || onGenerationType[0];
  return generationTypeOption ? [{ provider, model: generationTypeOption.model, count: input.fallbackCount }] : [];
}

/** Keeps the offered routes, with the option's display name, and one route per model. */
function offeredRoutes(options: CastingRoundOptionRecord[], routes: CastingRoute[]): CastingRoute[] {
  const kept: CastingRoute[] = [];
  for (const route of routes) {
    const found = findCastingRoundProvider(options, route);
    if (found && !kept.some((entry) => entry.model.key === route.model.key)) {
      kept.push({ provider: found.provider.provider, model: found.option.model, count: route.count });
    }
  }
  return kept;
}

function providerIdentity(provider: string, availability: ProviderAvailability[]): { label: string; available: boolean } {
  if (provider === HOST_GENERATION_PROVIDER.provider) {
    return { label: HOST_GENERATION_PROVIDER.label, available: true };
  }
  const known = availability.find((candidate) => candidate.provider === provider);
  if (!known) {
    throw castingRoundError(
      'CODEX_CASTING_ROUND_INVALID',
      `The Default Model List names provider ${provider}, which this Renku runtime does not know.`,
      'Update Renku and its skills together, then open the Casting round panel again.',
    );
  }
  return { label: known.label, available: known.available };
}
