import { createCodexServer, type CodexServerOptions } from '@gorenku/studio-codex';
import type { RenkuEdition } from '@gorenku/studio-core/server';
import { createGenerationCostEstimator } from '../commands/generation/cost-estimator.js';
import { createProviderComposition } from './provider-composition.js';

/** What the Codex panel server takes from the CLI in every edition: the one cost estimator, and the edition's providers. */
export type CodexProviderComposition = Pick<CodexServerOptions, 'costEstimator' | 'providerCatalog' | 'providerAvailability'>;

/**
 * What an edition supplies to its Codex panel server: its version, the panel
 * pages, where panel records live, how panel media reaches panels and how
 * reference thumbnails are made.
 */
export type CodexServerEditionParts = Pick<CodexServerOptions, 'version' | 'panelPages' | 'panelState' | 'panelMediaDelivery' | 'referenceThumbnails'>;

/** The Codex panel server's estimator and providers, as the renku program and Renku Cloud's Project objects compose them. */
export function createCodexProviderComposition(options: { edition?: RenkuEdition; homeDir?: string } = {}): CodexProviderComposition {
  return {
    costEstimator: createGenerationCostEstimator(),
    ...createProviderComposition(options),
  };
}

/**
 * The Codex panel server of an edition that hosts it in-process, as Renku
 * Cloud's Project objects do: the edition's parts with the shared estimator
 * and the edition's providers. Like the provider composition, this module
 * runs in the Workers runtime too, so it reads no files.
 */
export function createCodexServerForEdition(parts: CodexServerEditionParts, options: { edition: RenkuEdition }): ReturnType<typeof createCodexServer> {
  return createCodexServer({ ...parts, ...createCodexProviderComposition({ edition: options.edition }) });
}
