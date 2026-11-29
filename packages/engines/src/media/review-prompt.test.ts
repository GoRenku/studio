import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACME_PROVIDER_ID, createAcmeMediaProvider } from '../testing/fictional-provider.js';
import { createMemoryProviderMetadataCache } from '../shared/metadata-cache.js';
import type { MediaProvider, ProviderCatalogContext } from './contracts.js';
import { createMediaEngine } from './engine.js';

describe('the prompt written once', () => {
  const engine = createMediaEngine([createAcmeMediaProvider()]);

  it('puts the review prompt in the route prompt field for validate, estimate, native request and execute', async () => {
    const request = { model: 'image-basic', prompt: 'A stone harbor', input: { image_size: 'landscape' } };
    await expect(engine.validate(ACME_PROVIDER_ID, request, catalogContext())).resolves.toBeUndefined();
    await expect(engine.estimateCost(ACME_PROVIDER_ID, request, catalogContext())).resolves.toMatchObject({ state: 'computed' });
    await expect(engine.buildNativeRequest(ACME_PROVIDER_ID, request, catalogContext()))
      .resolves.toEqual({ model: 'image-basic', input: { image_size: 'landscape', prompt: 'A stone harbor' } });

    const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-review-prompt-'));
    const once = await engine.execute(ACME_PROVIDER_ID, request, { ...catalogContext(), credential: '', outputDirectory });
    const twice = await engine.execute(ACME_PROVIDER_ID, { model: 'image-basic', input: { image_size: 'landscape', prompt: 'A stone harbor' } }, {
      ...catalogContext(), credential: '', outputDirectory: `${outputDirectory}-twice`,
    });
    expect(once.requestId).toBe(twice.requestId);
  });

  it('accepts a prompt written in both places when they are the same', async () => {
    await expect(engine.buildNativeRequest(ACME_PROVIDER_ID, { model: 'image-basic', prompt: 'Dawn', input: { prompt: 'Dawn' } }, catalogContext()))
      .resolves.toEqual({ model: 'image-basic', input: { prompt: 'Dawn' } });
  });

  it('sends a prompt field the request sets itself as written, even when the review prompt differs', async () => {
    const request = { model: 'image-basic', prompt: 'Dawn', input: { prompt: 'Dusk, transformed for the route' } };
    await expect(engine.buildNativeRequest(ACME_PROVIDER_ID, request, catalogContext()))
      .resolves.toEqual({ model: 'image-basic', input: { prompt: 'Dusk, transformed for the route' } });
  });

  it('leaves a route with no prompt field as it is', async () => {
    await expect(engine.buildNativeRequest(ACME_PROVIDER_ID, { model: 'voice-basic', prompt: 'Calm and slow', input: { text: 'Hello.', voice_id: 'narrator' } }, catalogContext()))
      .resolves.toEqual({ model: 'voice-basic', input: { text: 'Hello.', voice_id: 'narrator' } });
  });

  it('leaves a request alone when the route schema has no such field', async () => {
    const checked: unknown[] = [];
    const provider: MediaProvider = {
      id: 'fixture',
      label: 'Fixture',
      cloudGeneration: 'provider-mcp',
      readInputSchema: async () => ({ type: 'object', properties: { text: { type: 'string' } } }),
      promptField: () => 'prompt',
      validate: async (request) => { checked.push(request.input); },
      buildNativeRequest: (request) => ({ input: request.input }),
      execute: async () => { throw new Error('not executed'); },
    };
    await expect(createMediaEngine([provider]).buildNativeRequest('fixture', { model: 'speech', prompt: 'Hello.', input: { text: 'Hello.' } }, catalogContext()))
      .resolves.toEqual({ input: { text: 'Hello.' } });
    expect(checked).toEqual([{ text: 'Hello.' }]);
  });

  it('refuses a native request that still names local files', async () => {
    await expect(engine.buildNativeRequest(ACME_PROVIDER_ID, {
      model: 'image-basic',
      input: { prompt: 'A harbor', reference_image_urls: [{ $file: '/tmp/reference.png', reviewLabel: 'Harbor' }] },
    }, catalogContext())).rejects.toMatchObject({ code: 'ENGINE_LOCAL_MEDIA_INVALID' });
  });
});

function catalogContext(): ProviderCatalogContext {
  return {
    metadataCache: createMemoryProviderMetadataCache(),
    fetch: globalThis.fetch,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 5_000,
  };
}
