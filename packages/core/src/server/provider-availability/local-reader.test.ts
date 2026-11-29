import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { updateProviderCredentials } from '../provider-credentials/index.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { createLocalProviderAvailabilityReader } from './local-reader.js';

describe('local provider availability', () => {
  it('F1: a provider is available on a person\'s own computer when its key is saved', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-local-availability-'));
    try {
      await updateProviderCredentials({
        homeDir,
        update: { changes: [{ provider: 'globex', value: 'saved-key' }] },
        providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      });

      await expect(createLocalProviderAvailabilityReader({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG }).read()).resolves.toEqual([
        { provider: 'acme', label: 'Acme', mediaKinds: ['image', 'video', 'audio'], available: false, reason: 'key-missing' },
        { provider: 'globex', label: 'Globex', mediaKinds: ['model'], available: true, reason: 'key-saved' },
      ]);
    } finally {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });
});
