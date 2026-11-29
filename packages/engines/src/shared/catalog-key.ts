import type { ProviderCatalogContext } from '../media/contracts.js';
import { EngineError } from './errors.js';

/** What the agent can record in place of a catalog read that needs a key. */
export type CatalogRecord = 'schema' | 'price';

/**
 * The provider key for a catalog endpoint the provider serves only to key
 * holders. Without a key, the read fails and names what the agent can record
 * instead (`details.record`): the schema or the price it read through the
 * provider's own tools. Catalogs a provider serves publicly never call this.
 */
export function requireCatalogKey(input: {
  provider: string;
  label: string;
  model: string;
  record: CatalogRecord;
  context: ProviderCatalogContext;
}): string {
  if (input.context.credential) {
    return input.context.credential;
  }
  const subject = input.record === 'schema' ? 'input schema' : 'price';
  throw new EngineError(
    'ENGINE_CATALOG_KEY_REQUIRED',
    `${input.label} serves the ${subject} of ${input.model} only with an API key, and no key is saved.`,
    { provider: input.provider, model: input.model, details: { record: input.record } },
  );
}
