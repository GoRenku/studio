import { describe, expect, it } from 'vitest';
import { createMediaProviders } from '@gorenku/studio-engines';
import { createRenkuMediaEngine } from './provider-registry.js';

describe('generation provider registry', () => {
  it('registers exactly the media providers Engines ships, in the order Engines lists them', () => {
    const providers = createMediaProviders();
    const engine = createRenkuMediaEngine();

    expect(providers.length).toBeGreaterThan(0);
    expect(engine.providerIds).toEqual(providers.map((provider) => provider.id));
    for (const provider of providers) {
      expect(engine.describeProvider(provider.id)).toEqual({
        id: provider.id,
        label: provider.label,
        cloudGeneration: provider.cloudGeneration,
      });
    }
  });
});
