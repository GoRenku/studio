import {
  createLocalProviderAvailabilityReader,
  currentRenkuEdition,
  type ProviderAvailability,
  type RenkuEdition,
  type ProviderAvailabilityReader,
  type ProviderCatalog,
  type ProviderDescriptor,
} from '@gorenku/studio-core/server';
import { listProviderDescriptors, type MediaEngine, type MediaProviderDescription } from '@gorenku/studio-engines';
import { createRenkuMediaEngine } from '../commands/generation/provider-registry.js';

/** The providers a runtime knows, and whether each can generate here. */
export interface ProviderComposition {
  providerCatalog: ProviderCatalog;
  providerAvailability: ProviderAvailabilityReader;
}

/** The runtime's provider catalog: the one it was given, or Renku's providers from Engines. */
export function resolveProviderCatalog(providerCatalog: ProviderCatalog | undefined): ProviderCatalog {
  return providerCatalog ?? listProviderDescriptors();
}

/**
 * Composes this runtime's providers. The renku program and Renku Cloud's
 * objects take Renku's providers from Engines; a runtime that composes other
 * providers, such as a test runtime with fictional ones, passes its own
 * catalog and media engine. On a person's own computer a provider is
 * available when its key is saved; in Renku Cloud, from how Engines says the
 * cloud reaches it. A runtime that composes Studio, such as the cloud's
 * objects, passes its edition; commands take the edition of their Core host.
 */
export function createProviderComposition(options: {
  edition?: RenkuEdition;
  homeDir?: string;
  mediaEngine?: MediaEngine;
  providerCatalog?: ProviderCatalog;
} = {}): ProviderComposition {
  const providerCatalog = resolveProviderCatalog(options.providerCatalog);
  return {
    providerCatalog,
    providerAvailability: (options.edition ?? currentRenkuEdition()) === 'cloud'
      ? createCloudProviderAvailabilityReader(providerCatalog, options.mediaEngine ?? createRenkuMediaEngine())
      : createLocalProviderAvailabilityReader({ homeDir: options.homeDir, providerCatalog }),
  };
}

/**
 * Renku Cloud holds no keys. A provider whose MCP server the person's AI app
 * connects is available through that app; any other provider, including one
 * Renku keeps keys for whose generation does not run through the media
 * engine, such as the Location World provider, is not offered in the cloud.
 */
function createCloudProviderAvailabilityReader(providerCatalog: ProviderCatalog, engine: MediaEngine): ProviderAvailabilityReader {
  return {
    async read() {
      return providerCatalog.map((descriptor) => engine.providerIds.includes(descriptor.id)
        ? cloudAvailability(descriptor, engine.describeProvider(descriptor.id))
        : notInCloud(descriptor));
    },
  };
}

function cloudAvailability(descriptor: ProviderDescriptor, description: MediaProviderDescription): ProviderAvailability {
  return description.cloudGeneration === 'provider-mcp'
    ? { provider: descriptor.id, label: descriptor.label, mediaKinds: [...descriptor.mediaKinds], available: true, reason: 'through-ai-app' }
    : notInCloud(descriptor);
}

function notInCloud(descriptor: ProviderDescriptor): ProviderAvailability {
  return { provider: descriptor.id, label: descriptor.label, mediaKinds: [...descriptor.mediaKinds], available: false, reason: 'not-in-cloud' };
}
