import type { ProviderCatalog } from '@gorenku/studio-core/server';

/**
 * The providers Codex tests compose in place of real ones: `acme` makes
 * images, video and audio and has a short-lived file host; `globex` makes 3D
 * models. Codex never imports Engines, so tests never name a real provider.
 */
export const FICTIONAL_PROVIDER_CATALOG: ProviderCatalog = Object.freeze([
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
]);
