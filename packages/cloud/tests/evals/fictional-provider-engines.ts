// Engines in the eval's Worker: Engines itself, with Engines' fictional
// providers in place of Renku's own, as the cloud tests compose them
// (src/testing/fictional-providers.ts). The eval's Wrangler configuration
// replaces @gorenku/studio-engines with this module, so Engines itself is
// imported by its file, which that replacement does not reach.
import { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import type { MediaProvider, ProviderDescriptor } from '../../../engines/dist/index.js';

export * from '../../../engines/dist/index.js';

export function createMediaProviders(): MediaProvider[] {
  return [createAcmeMediaProvider()];
}

export function listProviderDescriptors(): readonly ProviderDescriptor[] {
  return FICTIONAL_PROVIDER_DESCRIPTORS;
}
