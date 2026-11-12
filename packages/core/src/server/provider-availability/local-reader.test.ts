import { describe, expect, it } from 'vitest';
import { providerAvailabilityFromKey } from './local-reader.js';

describe('local provider availability', () => {
  it('F1: a provider is available on a person\'s own computer when its key is saved', () => {
    expect([
      { provider: 'acme-keyed', label: 'Acme Keyed', configured: true },
      { provider: 'acme-unkeyed', label: 'Acme Unkeyed', configured: false },
    ].map(providerAvailabilityFromKey)).toEqual([
      { provider: 'acme-keyed', label: 'Acme Keyed', available: true, reason: 'key-saved' },
      { provider: 'acme-unkeyed', label: 'Acme Unkeyed', available: false, reason: 'key-missing' },
    ]);
  });
});
