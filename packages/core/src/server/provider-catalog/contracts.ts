import type { ProviderMediaKind } from '../../client/provider-availability.js';

/**
 * Who a provider is: its id, the name people see, the variable its key is
 * saved under, what it makes and the hosts of its short-lived file links.
 * Core names no provider. Each runtime's composition root passes the
 * descriptors of the providers it loaded.
 */
export interface ProviderDescriptor {
  id: string;
  label: string;
  environmentVariable: string;
  mediaKinds: readonly ProviderMediaKind[];
  temporaryMediaHosts: readonly string[];
}

/** Every provider a runtime knows, in the order Renku Settings lists them. */
export type ProviderCatalog = readonly ProviderDescriptor[];
