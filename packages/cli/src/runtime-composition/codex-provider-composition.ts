import type { CodexServerOptions } from '@gorenku/studio-codex';
import type { RenkuEdition } from '@gorenku/studio-core/server';
import { createGenerationCostEstimator } from '../commands/generation/cost-estimator.js';
import { createProviderComposition } from './provider-composition.js';

/** What the Codex panel server takes from the CLI in every edition: the one cost estimator, and the edition's providers. */
export type CodexProviderComposition = Pick<CodexServerOptions, 'costEstimator' | 'providerCatalog' | 'providerAvailability'>;

/**
 * The Codex panel server's estimator and providers, as the renku program and
 * Renku Cloud's Project objects compose them. Like the provider composition,
 * this module runs in the Workers runtime too, so it reads no files.
 */
export function createCodexProviderComposition(options: { edition?: RenkuEdition; homeDir?: string } = {}): CodexProviderComposition {
  return {
    costEstimator: createGenerationCostEstimator(),
    ...createProviderComposition(options),
  };
}
