import { describe, expect, it } from 'vitest';
import { createMediaProviders } from '../providers/media-providers.js';
import { createLocationWorldProvider } from '../providers/world-labs/index.js';
import { listProviderDescriptors } from './catalog.js';

describe('provider descriptors', () => {
  const descriptors = listProviderDescriptors();

  it('names each provider once, with a key variable and at least one media kind', () => {
    expect(new Set(descriptors.map((descriptor) => descriptor.id)).size).toBe(descriptors.length);
    expect(new Set(descriptors.map((descriptor) => descriptor.environmentVariable)).size).toBe(descriptors.length);
    for (const descriptor of descriptors) {
      expect(descriptor.label.trim()).not.toBe('');
      expect(descriptor.environmentVariable).toMatch(/^[A-Z][A-Z0-9_]*$/);
      expect(descriptor.mediaKinds.length).toBeGreaterThan(0);
    }
  });

  it('describes every shipped media provider with its own id and label', () => {
    for (const provider of createMediaProviders()) {
      expect(descriptors).toContainEqual(expect.objectContaining({ id: provider.id, label: provider.label }));
    }
  });

  it('describes the Location World provider as a maker of 3D models', () => {
    const provider = createLocationWorldProvider();
    expect(descriptors).toContainEqual(expect.objectContaining({ id: provider.id, label: provider.label, mediaKinds: ['model'] }));
  });

  it('describes no provider that Engines cannot run', () => {
    const runnable = new Set([...createMediaProviders().map((provider) => provider.id), createLocationWorldProvider().id]);
    expect(descriptors.filter((descriptor) => !runnable.has(descriptor.id))).toEqual([]);
  });

  it('lists temporary link hosts as bare host names', () => {
    for (const host of descriptors.flatMap((descriptor) => descriptor.temporaryMediaHosts)) {
      expect(host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    }
  });
});
