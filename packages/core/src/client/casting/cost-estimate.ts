import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ImageDetailLevel } from '../default-models.js';
import type { GenerationCostEstimate } from '../generation-cost-estimate.js';
import type { GenerationTypeModel } from '../project-settings.js';
import type { CastingEstimatedCost, CastingRoute } from './model.js';

/** One provider's estimate for one casting candidate at each detail level; host plan routes carry plan usage. */
export interface CastingProviderEstimate {
  provider: string;
  estimates: Record<ImageDetailLevel, GenerationCostEstimate>;
}

export interface CastingModelEstimate {
  model: GenerationTypeModel;
  providers: CastingProviderEstimate[];
}

/** One route of a round, priced for one image: its model's name, its image count and the estimate. */
export interface CastingRouteImageEstimate {
  name: string;
  count: number;
  estimate: GenerationCostEstimate;
}

export interface CastingRoundCostEstimate {
  /** Null when any charged route has no estimate or no route is charged. */
  amountUsd: number | null;
  breakdown: Array<{ name: string; amountUsd: number }>;
  unpriced: string[];
  hostPlanOnly: boolean;
}

/**
 * Aggregates the estimates of one detail level by image count over `roundCount` rounds with the
 * same routes (one round per costume of a character sheet round); provider pricing stays in Engines.
 */
export function estimateCastingRoundCost(input: {
  options: CastingModelEstimate[];
  routes: CastingRoute[];
  detail: ImageDetailLevel;
  roundCount: number;
}): CastingRoundCostEstimate {
  const { options, routes, detail, roundCount } = input;
  return sumCastingRouteImageEstimates(routes.map((route) => {
    const option = options.find((candidate) => candidate.model.key === route.model.key);
    const provider = option?.providers.find((candidate) => candidate.provider === route.provider);
    if (!option || !provider) {
      throw new StructuredError({ code: 'CASTING_ROUND_ESTIMATE_ROUTE_INVALID', message: 'Estimate a model and provider offered for this Casting Round.' });
    }
    return { name: option.model.name, count: route.count, estimate: provider.estimates[detail] };
  }), roundCount);
}

/** Sums one image estimate per route by its image count over `roundCount` rounds with the same routes. */
export function sumCastingRouteImageEstimates(routes: CastingRouteImageEstimate[], roundCount: number): CastingRoundCostEstimate {
  const breakdown: CastingRoundCostEstimate['breakdown'] = [];
  const unpriced: string[] = [];
  let hostCount = 0;
  for (const { name, count, estimate } of routes) {
    if (estimate.state === 'hostPlanUsage') {
      hostCount += 1;
    } else if (estimate.amountUsd === null) {
      unpriced.push(name);
    } else {
      breakdown.push({ name, amountUsd: roundUsd(estimate.amountUsd * count * roundCount) });
    }
  }
  return {
    amountUsd: unpriced.length > 0 || breakdown.length === 0 ? null : roundUsd(breakdown.reduce((total, entry) => total + entry.amountUsd, 0)),
    breakdown,
    unpriced,
    hostPlanOnly: routes.length > 0 && hostCount === routes.length,
  };
}

/** What a round stores of its estimate: the provider charge in USD, or null when it has none. */
export function castingRoundEstimatedCost(estimate: CastingRoundCostEstimate): CastingEstimatedCost | null {
  return estimate.amountUsd === null ? null : { amount: estimate.amountUsd, currency: 'USD' };
}

function roundUsd(amount: number): number {
  return Math.round(amount * 1e6) / 1e6;
}
