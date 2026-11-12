import {
  createLocalProviderAvailabilityReader,
  listProviderCredentialDescriptors,
  readRenkuEdition,
  type ProviderAvailability,
  type ProviderAvailabilityReader,
} from '@gorenku/studio-core/server';
import type { MediaEngine, MediaProviderDescription } from '@gorenku/studio-engines';
import { createRenkuMediaEngine } from '../commands/generation/provider-registry.js';

/**
 * The provider availability of this runtime's edition: on a person's own
 * computer, a provider is available when its key is saved; in Renku Cloud,
 * from how Engines says the cloud reaches it.
 */
export function createProviderAvailabilityReader(options: { homeDir?: string; mediaEngine?: MediaEngine } = {}): ProviderAvailabilityReader {
  return readRenkuEdition() === 'cloud'
    ? createCloudProviderAvailabilityReader(options.mediaEngine ?? createRenkuMediaEngine())
    : createLocalProviderAvailabilityReader({ homeDir: options.homeDir });
}

/**
 * Renku Cloud holds no keys. A provider whose MCP server the person's AI app
 * connects is available through that app; any other Engines provider is not
 * offered in the cloud. A provider Renku keeps keys for but whose generation
 * does not run through Engines, such as the Location World provider, is not
 * offered in the cloud either.
 */
function createCloudProviderAvailabilityReader(engine: MediaEngine): ProviderAvailabilityReader {
  return {
    async read() {
      const described = engine.providerIds.map((provider) => engine.describeProvider(provider));
      const outsideEngines = listProviderCredentialDescriptors()
        .filter((descriptor) => !engine.providerIds.includes(descriptor.provider))
        .map(({ provider, label }): ProviderAvailability => ({ provider, label, available: false, reason: 'not-in-cloud' }));
      return [...described.map(cloudAvailability), ...outsideEngines];
    },
  };
}

function cloudAvailability({ id, label, cloudGeneration }: MediaProviderDescription): ProviderAvailability {
  return cloudGeneration === 'provider-mcp'
    ? { provider: id, label, available: true, reason: 'through-ai-app' }
    : { provider: id, label, available: false, reason: 'not-in-cloud' };
}
