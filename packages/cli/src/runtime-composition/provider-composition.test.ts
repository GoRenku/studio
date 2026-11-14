import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMediaEngine, listProviderDescriptors } from '@gorenku/studio-engines';
import { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';
import { createRenkuMediaEngine } from '../commands/generation/provider-registry.js';
import { createProviderComposition, resolveProviderCatalog } from './provider-composition.js';

let homeDir: string;

beforeEach(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-provider-composition-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('provider composition', () => {
  it('uses the catalog it is given, and Renku\'s providers from Engines when given none', () => {
    expect(resolveProviderCatalog(FICTIONAL_PROVIDER_DESCRIPTORS)).toBe(FICTIONAL_PROVIDER_DESCRIPTORS);
    expect(resolveProviderCatalog(undefined)).toEqual(listProviderDescriptors());
    expect(createProviderComposition({ homeDir, providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS }).providerCatalog)
      .toBe(FICTIONAL_PROVIDER_DESCRIPTORS);
  });

  it('F1: on a person\'s own computer, a provider is available when its key is saved, in catalog order', async () => {
    vi.stubEnv('RENKU_EDITION', undefined);
    await fs.mkdir(path.join(homeDir, '.config', 'renku'), { recursive: true });
    await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), 'GLOBEX_API_KEY=test-key\n');

    const { providerAvailability } = createProviderComposition({
      homeDir,
      mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    });

    expect(await providerAvailability.read()).toEqual([
      { provider: 'acme', label: 'Acme', mediaKinds: ['image', 'video', 'audio'], available: false, reason: 'key-missing' },
      { provider: 'globex', label: 'Globex', mediaKinds: ['model'], available: true, reason: 'key-saved' },
    ]);
  });

  it('F1: in Renku Cloud, a provider is available through the AI app when the media engine reaches it through its MCP server', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    const acmeDesk = { ...createAcmeMediaProvider(), id: 'acme-desk', label: 'Acme Desk', cloudGeneration: 'unavailable' as const };
    const providerCatalog = [
      ...FICTIONAL_PROVIDER_DESCRIPTORS,
      { id: 'acme-desk', label: 'Acme Desk', environmentVariable: 'ACME_DESK_API_KEY', mediaKinds: ['image' as const], temporaryMediaHosts: [] },
    ];

    const { providerAvailability } = createProviderComposition({
      homeDir,
      mediaEngine: createMediaEngine([createAcmeMediaProvider(), acmeDesk]),
      providerCatalog,
    });

    expect(await providerAvailability.read()).toEqual([
      { provider: 'acme', label: 'Acme', mediaKinds: ['image', 'video', 'audio'], available: true, reason: 'through-ai-app' },
      // A provider Renku keeps a key for whose generation the media engine does not run is not offered in the cloud.
      { provider: 'globex', label: 'Globex', mediaKinds: ['model'], available: false, reason: 'not-in-cloud' },
      { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['image'], available: false, reason: 'not-in-cloud' },
    ]);
  });

  it('F1: in Renku Cloud, Renku\'s own providers follow Engines, and every provider Renku knows has an answer', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    const engine = createRenkuMediaEngine();

    const availability = await createProviderComposition({ homeDir }).providerAvailability.read();

    expect(availability.map(({ provider }) => provider)).toEqual(listProviderDescriptors().map(({ id }) => id));
    for (const descriptor of listProviderDescriptors()) {
      const reachable = engine.providerIds.includes(descriptor.id)
        && engine.describeProvider(descriptor.id).cloudGeneration === 'provider-mcp';
      expect(availability.find((entry) => entry.provider === descriptor.id)).toEqual({
        provider: descriptor.id,
        label: descriptor.label,
        mediaKinds: [...descriptor.mediaKinds],
        available: reachable,
        reason: reachable ? 'through-ai-app' : 'not-in-cloud',
      });
    }
  });

  it('uses the edition a runtime passes instead of RENKU_EDITION', async () => {
    vi.stubEnv('RENKU_EDITION', undefined);

    const { providerAvailability } = createProviderComposition({
      edition: 'cloud',
      homeDir,
      mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
      providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
    });

    expect(await providerAvailability.read()).toEqual([
      { provider: 'acme', label: 'Acme', mediaKinds: ['image', 'video', 'audio'], available: true, reason: 'through-ai-app' },
      { provider: 'globex', label: 'Globex', mediaKinds: ['model'], available: false, reason: 'not-in-cloud' },
    ]);
  });

  it('fails clearly when the edition is set to anything but the cloud', () => {
    vi.stubEnv('RENKU_EDITION', 'hosted');
    expect(() => createProviderComposition({ homeDir, providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS }))
      .toThrowError(expect.objectContaining({ code: 'CORE_EDITION_INVALID' }));
  });

  it('names each provider the same way in the media engine and in the provider catalog', () => {
    const engine = createRenkuMediaEngine();
    for (const descriptor of listProviderDescriptors().filter(({ id }) => engine.providerIds.includes(id))) {
      expect(engine.describeProvider(descriptor.id).label).toBe(descriptor.label);
    }
  });
});
