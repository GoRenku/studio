import type { ProviderAvailability } from '../../client/provider-availability.js';
import type { ProviderCredentialStatus } from '../../client/provider-credentials.js';
import type { RenkuConfigPathOptions } from '../config/paths.js';
import { readProviderCredentials } from '../provider-credentials/index.js';
import type { ProviderAvailabilityReader } from './contracts.js';

/** On a person's own computer, a provider is available when its key is saved. */
export function createLocalProviderAvailabilityReader(options: Pick<RenkuConfigPathOptions, 'homeDir'> = {}): ProviderAvailabilityReader {
  return {
    async read() {
      const credentials = await readProviderCredentials({ homeDir: options.homeDir });
      return credentials.providers.map(providerAvailabilityFromKey);
    },
  };
}

export function providerAvailabilityFromKey(status: ProviderCredentialStatus): ProviderAvailability {
  return {
    provider: status.provider,
    label: status.label,
    available: status.configured,
    reason: status.configured ? 'key-saved' : 'key-missing',
  };
}
