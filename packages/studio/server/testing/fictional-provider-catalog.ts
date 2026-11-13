import type { ProviderCatalog } from '@gorenku/studio-core/server';

/**
 * The fictional providers Studio tests use in place of a real runtime's
 * catalog. Studio never loads Engines, so its tests describe these here.
 */
export const FICTIONAL_PROVIDER_CATALOG: ProviderCatalog = [
  {
    id: 'acme',
    label: 'Acme',
    environmentVariable: 'ACME_API_KEY',
    mediaKinds: ['image', 'video', 'audio'],
    temporaryMediaHosts: ['files.acme.test'],
  },
  {
    id: 'globex',
    label: 'Globex',
    environmentVariable: 'GLOBEX_API_KEY',
    mediaKinds: ['model'],
    temporaryMediaHosts: [],
  },
];
