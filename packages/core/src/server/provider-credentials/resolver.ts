import {
  readSavedProviderCredential,
  type ProviderCredentialCatalogOptions,
} from './store.js';

/** The saved key of one provider in the catalog, or null when none is saved or the provider is unknown. */
export async function resolveRenkuProviderCredential(
  provider: string,
  options: ProviderCredentialCatalogOptions
): Promise<string | null> {
  const descriptor = options.providerCatalog.find((entry) => entry.id === provider);
  return descriptor
    ? readSavedProviderCredential(descriptor.environmentVariable, options)
    : null;
}
