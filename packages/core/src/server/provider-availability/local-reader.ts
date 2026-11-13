import type { ProviderAvailability } from '../../client/provider-availability.js';
import type { ProviderCredentialStatus } from '../../client/provider-credentials.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import type { ProviderCatalog, ProviderDescriptor } from '../provider-catalog/contracts.js';
import { readProviderCredentials } from '../provider-credentials/index.js';
import type { ProviderAvailabilityReader } from './contracts.js';

/** On a person's own computer, a provider is available when its key is saved. */
export function createLocalProviderAvailabilityReader(
  options: Pick<RenkuConfigPathOptions, 'homeDir'> & { providerCatalog: ProviderCatalog },
): ProviderAvailabilityReader {
  return {
    async read() {
      const credentials = await readProviderCredentials({ homeDir: options.homeDir, providerCatalog: options.providerCatalog });
      return options.providerCatalog.map((descriptor) => providerAvailabilityFromKey(
        descriptor,
        credentials.providers.find((status) => status.provider === descriptor.id),
      ));
    },
  };
}

function providerAvailabilityFromKey(descriptor: ProviderDescriptor, status: ProviderCredentialStatus | undefined): ProviderAvailability {
  const configured = status?.configured ?? false;
  return {
    provider: descriptor.id,
    label: descriptor.label,
    mediaKinds: [...descriptor.mediaKinds],
    available: configured,
    reason: configured ? 'key-saved' : 'key-missing',
  };
}
