import { isStructuredError } from '@gorenku/studio-diagnostics';
import { generationRouteBilling, hostPlanUsageEstimate, type GenerationCostEstimate } from '@gorenku/studio-core/client';
import type { GenerationCostEstimator } from '@gorenku/studio-codex';
import { isEngineError, type CostEstimate, type MediaEngine, type ProviderCatalogContext } from '@gorenku/studio-engines';
import { createCatalogContext, type ProviderContextInput } from './engine-context.js';
import { engineErrorSuggestion } from './engine-errors.js';
import { createRenkuMediaEngine } from './provider-registry.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

/**
 * The one estimator every review, preview and picker uses. Host plan routes
 * get the plan usage envelope; every other route gets the Engines estimate
 * from saved prices. A failed estimate never blocks a review: it is reported
 * as a missing price.
 */
export function createGenerationCostEstimator(options: {
  mediaEngine?: MediaEngine;
  createCatalogContext?: (input: ProviderContextInput) => Promise<ProviderCatalogContext>;
  /** The runtime's providers; unset, Renku's providers from Engines. */
  providerCatalog?: ProviderCatalog;
} = {}): GenerationCostEstimator {
  return {
    async estimate(input) {
      if (generationRouteBilling(input.provider) === 'hostPlanUsage') {
        return hostPlanUsageEstimate(input.requestSha256);
      }
      const controller = new AbortController();
      try {
        const context = await (options.createCatalogContext ?? createCatalogContext)({
          provider: input.provider,
          providerCatalog: resolveProviderCatalog(options.providerCatalog),
          homeDir: input.homeDir,
          signal: controller.signal,
        });
        const engine = options.mediaEngine ?? createRenkuMediaEngine();
        const estimate = input.request === undefined
          ? await engine.estimateRouteDefaultsCost(input.provider, input.model, context, input.fields)
          : await engine.estimateCost(input.provider, { model: input.model, input: input.request }, context);
        return toGenerationCostEstimate(estimate, input.requestSha256);
      } catch (error) {
        if (!isEngineError(error) && !isStructuredError(error)) {
          throw error;
        }
        return {
          state: 'missingPrice',
          amountUsd: null,
          basis: 'The estimate is unavailable',
          observedAt: null,
          sourceUrl: null,
          notes: [error.message, ...(isEngineError(error) ? [engineErrorSuggestion(error)].filter((note): note is string => Boolean(note)) : [])],
          requestSha256: input.requestSha256,
        };
      }
    },
  };
}

function toGenerationCostEstimate(estimate: CostEstimate, requestSha256: string | null): GenerationCostEstimate {
  return {
    state: estimate.state,
    amountUsd: estimate.amountUsd ?? null,
    basis: estimate.basis,
    observedAt: estimate.observedAt ?? null,
    sourceUrl: estimate.sourceUrl ?? null,
    notes: estimate.notes,
    requestSha256,
  };
}
