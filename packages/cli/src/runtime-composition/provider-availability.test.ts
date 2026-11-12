import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listProviderCredentialDescriptors } from '@gorenku/studio-core/server';
import { createMediaEngine } from '@gorenku/studio-engines';
import { createAcmeMediaProvider } from '@gorenku/studio-engines/testing';
import { createRenkuMediaEngine } from '../commands/generation/provider-registry.js';
import { createProviderAvailabilityReader } from './provider-availability.js';

let homeDir: string;

beforeEach(async () => {
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-provider-availability-'));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('provider availability by edition', () => {
  it('F1: in Renku Cloud, a provider is available through the AI app when Engines reaches it through its MCP server', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    const acme = createAcmeMediaProvider();
    const engine = createMediaEngine([acme, { ...createAcmeMediaProvider(), id: 'acme-desk', label: 'Acme Desk', cloudGeneration: 'unavailable' }]);

    const availability = await createProviderAvailabilityReader({ homeDir, mediaEngine: engine }).read();

    expect(availability.slice(0, 2)).toEqual([
      { provider: 'acme', label: 'Acme', available: true, reason: 'through-ai-app' },
      { provider: 'acme-desk', label: 'Acme Desk', available: false, reason: 'not-in-cloud' },
    ]);
    // Providers Renku keeps keys for but this runtime's Engines does not register are not offered in the cloud.
    expect(availability.slice(2)).toEqual(listProviderCredentialDescriptors().map(({ provider, label }) => (
      { provider, label, available: false, reason: 'not-in-cloud' }
    )));
  });

  it('F1: in Renku Cloud, Renku\'s own providers follow Engines, and every provider Renku knows has an answer', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    const engine = createRenkuMediaEngine();

    const availability = await createProviderAvailabilityReader({ homeDir }).read();

    for (const descriptor of listProviderCredentialDescriptors()) {
      const answer = availability.find((entry) => entry.provider === descriptor.provider);
      const registered = engine.providerIds.includes(descriptor.provider);
      const reachable = registered && engine.describeProvider(descriptor.provider).cloudGeneration === 'provider-mcp';
      expect(answer).toEqual({
        provider: descriptor.provider,
        label: descriptor.label,
        available: reachable,
        reason: reachable ? 'through-ai-app' : 'not-in-cloud',
      });
    }
  });

  it('F1: on a person\'s own computer, a provider is available when its key is saved', async () => {
    vi.stubEnv('RENKU_EDITION', undefined);
    const [keyed, ...others] = listProviderCredentialDescriptors();
    await fs.mkdir(path.join(homeDir, '.config', 'renku'), { recursive: true });
    await fs.writeFile(path.join(homeDir, '.config', 'renku', '.env'), `${keyed!.environmentVariable}=test-key\n`);

    const availability = await createProviderAvailabilityReader({ homeDir, mediaEngine: createMediaEngine([createAcmeMediaProvider()]) }).read();

    expect(availability).toEqual([
      { provider: keyed!.provider, label: keyed!.label, available: true, reason: 'key-saved' },
      ...others.map(({ provider, label }) => ({ provider, label, available: false, reason: 'key-missing' })),
    ]);
  });

  it('fails clearly when the edition is set to anything but the cloud', () => {
    vi.stubEnv('RENKU_EDITION', 'hosted');
    expect(() => createProviderAvailabilityReader({ homeDir })).toThrowError(expect.objectContaining({ code: 'CORE_EDITION_INVALID' }));
  });

  it('names each provider the same way in Engines and in saved keys', () => {
    const engine = createRenkuMediaEngine();
    for (const descriptor of listProviderCredentialDescriptors().filter(({ provider }) => engine.providerIds.includes(provider))) {
      expect(engine.describeProvider(descriptor.provider).label).toBe(descriptor.label);
    }
  });
});
