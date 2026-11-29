import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMediaEngine, createMemoryProviderMetadataCache, type ProviderExecutionContext } from '../index.js';
import { ACME_MODELS, ACME_PROVIDER_ID, createAcmeMediaProvider } from './fictional-provider.js';

describe('the acme fictional provider', () => {
  it('serves a static schema and price for every route and estimates without a key', async () => {
    const engine = createMediaEngine([createAcmeMediaProvider()]);
    const context = providerContext();
    expect(ACME_MODELS).toEqual(['image-basic', 'video-basic', 'voice-basic']);
    for (const model of ACME_MODELS) {
      await expect(engine.readInputSchema(ACME_PROVIDER_ID, model, context)).resolves.toMatchObject({ type: 'object' });
      await expect(engine.readRoutePrice(ACME_PROVIDER_ID, model, context)).resolves.toMatchObject({ currency: 'USD' });
    }
    await expect(engine.estimateCost(ACME_PROVIDER_ID, { model: 'image-basic', input: { prompt: 'a harbor', num_images: 3 } }, context))
      .resolves.toMatchObject({ state: 'computed', amountUsd: 0.06 });
  });

  it('validates requests against the route schema and refuses unknown routes', async () => {
    const engine = createMediaEngine([createAcmeMediaProvider()]);
    const context = providerContext();
    await expect(engine.validate(ACME_PROVIDER_ID, { model: 'image-basic', input: { prompt: 'a harbor', reference_image_urls: [{ $file: 'tmp/ref.png' }] } }, context)).resolves.toBeUndefined();
    await expect(engine.validate(ACME_PROVIDER_ID, { model: 'voice-basic', input: { text: 'Hello.' } }, context))
      .rejects.toMatchObject({ code: 'ENGINE_REQUEST_INVALID' });
    await expect(engine.validate(ACME_PROVIDER_ID, { model: 'sound-basic', input: {} }, context))
      .rejects.toMatchObject({ code: 'ENGINE_INPUT_SCHEMA_UNAVAILABLE' });
  });

  it('writes the same small output files for the same request', async () => {
    const engine = createMediaEngine([createAcmeMediaProvider()]);
    const run = async (model: string, input: Record<string, string | number>) => {
      const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-acme-'));
      const result = await engine.execute(ACME_PROVIDER_ID, { model, input }, { ...providerContext(), outputDirectory });
      return { result, bytes: await Promise.all(result.artifacts.map((artifact) => fs.readFile(artifact.path))) };
    };
    const first = await run('image-basic', { prompt: 'a harbor', num_images: 2 });
    const second = await run('image-basic', { prompt: 'a harbor', num_images: 2 });
    expect(first.result.requestId).toBe(second.result.requestId);
    expect(first.result.artifacts.map((artifact) => [path.basename(artifact.path), artifact.mimeType])).toEqual([['output-01.png', 'image/png'], ['output-02.png', 'image/png']]);
    expect(first.bytes).toEqual(second.bytes);
    expect(first.bytes[0]!.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect((await run('voice-basic', { text: 'Hello.', voice_id: 'narrator' })).bytes[0]!.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect((await run('video-basic', { prompt: 'waves' })).bytes[0]!.subarray(4, 8).toString('ascii')).toBe('ftyp');
  });
});

function providerContext(): Omit<ProviderExecutionContext, 'outputDirectory'> {
  return {
    credential: '',
    metadataCache: createMemoryProviderMetadataCache(),
    fetch: globalThis.fetch,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 5_000,
  };
}
