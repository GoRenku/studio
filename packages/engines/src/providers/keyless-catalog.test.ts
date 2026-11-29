import { describe, expect, it, vi } from 'vitest';
import type { JsonValue, MediaProvider, ProviderCatalogContext } from '../media/contracts.js';
import { createMediaEngine } from '../media/engine.js';
import { createMemoryProviderMetadataCache } from '../shared/metadata-cache.js';
import { createComfyRouterMediaProvider } from './comfy-router/index.js';
import { createElevenLabsMediaProvider } from './elevenlabs/index.js';
import { createFalMediaProvider } from './fal-ai/index.js';
import { createPikaMediaProvider } from './pika/index.js';
import { createReplicateMediaProvider } from './replicate/index.js';
import { createWaveSpeedMediaProvider } from './wavespeed/index.js';

// Fictional routes on each real provider: the provider modules own how their catalogs are reached.
const ROUTES = {
  fal: 'acme/still-image',
  replicate: 'acme/still-image',
  wavespeed: 'acme/still-image',
  pika: 'acme/still-image',
  comfy: 'acme/still-1',
  elevenlabs: 'acme_voice_v1',
} as const;

const RECORDED_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['prompt'],
  properties: { prompt: { type: 'string', minLength: 1 }, steps: { type: 'integer', maximum: 8, default: 4 } },
} satisfies JsonValue;

function keylessContext(fetch: typeof globalThis.fetch): ProviderCatalogContext {
  return {
    metadataCache: createMemoryProviderMetadataCache(),
    fetch,
    clock: () => new Date('2026-11-12T12:00:00.000Z'),
    sleep: async () => undefined,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 1_000,
  };
}

function refusingFetch() {
  return vi.fn<typeof fetch>(async (url) => {
    throw new Error(`No request was expected: ${String(url)}`);
  });
}

describe('provider catalogs without a key', () => {
  it('F2: Fal.ai reads a route schema from its public catalog and validates against it with no key', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toContain('https://api.fal.ai/v1/models?');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      return Response.json(falModelSearch(ROUTES.fal));
    });
    const engine = createMediaEngine([createFalMediaProvider()]);
    const context = keylessContext(fetchMock);

    await expect(engine.readInputSchema('fal-ai', ROUTES.fal, context)).resolves.toMatchObject({ required: ['prompt'] });
    await expect(engine.validate('fal-ai', { model: ROUTES.fal, input: { prompt: 'A harbor at dawn' } }, context)).resolves.toBeUndefined();
    await expect(engine.validate('fal-ai', { model: ROUTES.fal, input: {} }, context)).rejects.toMatchObject({ code: 'ENGINE_REQUEST_INVALID' });
  });

  it('F2: Pika reads its public catalog, price and quote with no key', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(new Headers(init?.headers).has('X-API-Key')).toBe(false);
      return String(url).endsWith('/quote')
        ? Response.json({ sell_usd: '0.04', micro_usd: 40000 })
        : Response.json(pikaCatalogRecord(ROUTES.pika));
    });
    const provider = createPikaMediaProvider();
    const context = keylessContext(fetchMock);

    await expect(provider.readInputSchema!(ROUTES.pika, context)).resolves.toMatchObject({ required: ['prompt'] });
    await expect(provider.validate({ model: ROUTES.pika, input: { prompt: 'A harbor at dawn' } }, context)).resolves.toBeUndefined();
    await expect(provider.readPrice!(ROUTES.pika, context)).resolves.toMatchObject({ components: [{ unit: 'image' }] });
    await expect(provider.quoteCost!(ROUTES.pika, { prompt: 'A harbor at dawn' }, context)).resolves.toMatchObject({ amountUsd: 0.04 });
  });

  it('F3: ElevenLabs validates against its built-in route contract with no key and no request', async () => {
    const fetchMock = refusingFetch();
    const provider = createElevenLabsMediaProvider();
    const context = keylessContext(fetchMock);

    await expect(provider.readInputSchema!(ROUTES.elevenlabs, context)).resolves.toMatchObject({ required: ['text', 'voice'] });
    await expect(provider.validate({ model: ROUTES.elevenlabs, input: { text: 'Hello.', voice: 'voice_1' } }, context)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['Fal.ai price', () => createFalMediaProvider().readPrice!(ROUTES.fal, keylessContext(refusingFetch())), 'fal-ai', 'price'],
    ['Replicate schema', () => createReplicateMediaProvider().readInputSchema!(ROUTES.replicate, keylessContext(refusingFetch())), 'replicate', 'schema'],
    ['Replicate validation', () => createReplicateMediaProvider().validate({ model: ROUTES.replicate, input: { prompt: 'x' } }, keylessContext(refusingFetch())), 'replicate', 'schema'],
    ['WaveSpeed schema', () => createWaveSpeedMediaProvider().readInputSchema!(ROUTES.wavespeed, keylessContext(refusingFetch())), 'wavespeed-ai', 'schema'],
    ['WaveSpeed price', () => createWaveSpeedMediaProvider().readPrice!(ROUTES.wavespeed, keylessContext(refusingFetch())), 'wavespeed-ai', 'price'],
    ['WaveSpeed quote', () => createWaveSpeedMediaProvider().quoteCost!(ROUTES.wavespeed, { prompt: 'x' }, keylessContext(refusingFetch())), 'wavespeed-ai', 'price'],
    ['Comfy Router schema', () => createComfyRouterMediaProvider().readInputSchema!(ROUTES.comfy, keylessContext(refusingFetch())), 'comfy-router', 'schema'],
    ['Comfy Router quote', () => createComfyRouterMediaProvider().quoteCost!(ROUTES.comfy, { prompt: 'x' }, keylessContext(refusingFetch())), 'comfy-router', 'price'],
  ] as const)('F2: %s fails clearly before any request when the provider serves it only to key holders', async (_name, read, provider, record) => {
    await expect(read()).rejects.toMatchObject({ code: 'ENGINE_CATALOG_KEY_REQUIRED', provider, details: { record } });
  });
});

describe('recorded input schemas', () => {
  const providers: [string, () => MediaProvider, string][] = [
    ['fal-ai', createFalMediaProvider, ROUTES.fal],
    ['replicate', createReplicateMediaProvider, ROUTES.replicate],
    ['wavespeed-ai', createWaveSpeedMediaProvider, ROUTES.wavespeed],
    ['pika', createPikaMediaProvider, ROUTES.pika],
    ['comfy-router', createComfyRouterMediaProvider, ROUTES.comfy],
    ['elevenlabs', createElevenLabsMediaProvider, ROUTES.elevenlabs],
  ];

  it.each(providers)('F2: a recorded schema is the %s route schema for reading and validation, with no key and no catalog request', async (provider, create, model) => {
    const fetchMock = refusingFetch();
    const engine = createMediaEngine([create()]);
    const context = keylessContext(fetchMock);

    await expect(engine.recordInputSchema(provider, model, RECORDED_SCHEMA, context)).resolves.toEqual(RECORDED_SCHEMA);

    await expect(engine.readRecordedInputSchema(provider, model, context)).resolves.toEqual(RECORDED_SCHEMA);
    await expect(engine.readInputSchema(provider, model, context)).resolves.toEqual(RECORDED_SCHEMA);
    await expect(engine.validate(provider, { model, input: { prompt: 'A harbor at dawn', steps: 6 } }, context)).resolves.toBeUndefined();
    await expect(engine.validate(provider, { model, input: { prompt: 'A harbor at dawn', steps: 12 } }, context))
      .rejects.toMatchObject({ code: 'ENGINE_REQUEST_INVALID', provider });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('F2: recording again replaces the schema, and a schema that is not a JSON Schema object is refused', async () => {
    const engine = createMediaEngine([createReplicateMediaProvider()]);
    const context = keylessContext(refusingFetch());
    await engine.recordInputSchema('replicate', ROUTES.replicate, RECORDED_SCHEMA, context);
    const replacement = { type: 'object', required: ['text'], properties: { text: { type: 'string' } } };

    await engine.recordInputSchema('replicate', ROUTES.replicate, replacement, context);

    await expect(engine.readInputSchema('replicate', ROUTES.replicate, context)).resolves.toEqual(replacement);
    await expect(engine.recordInputSchema('replicate', ROUTES.replicate, ['not', 'a', 'schema'], context))
      .rejects.toMatchObject({ code: 'ENGINE_METADATA_INVALID' });
    await expect(engine.recordInputSchema('replicate', ROUTES.replicate, { type: 'no-such-type' }, context))
      .rejects.toMatchObject({ code: 'ENGINE_METADATA_INVALID' });
    expect(() => engine.recordInputSchema('missing', ROUTES.replicate, replacement, context))
      .toThrowError(expect.objectContaining({ code: 'ENGINE_PROVIDER_UNSUPPORTED' }));
  });

  it('F4: estimate defaults come from the recorded schema when the catalog needs a key', async () => {
    const engine = createMediaEngine([createReplicateMediaProvider()]);
    const context = keylessContext(refusingFetch());
    await engine.recordInputSchema('replicate', ROUTES.replicate, RECORDED_SCHEMA, context);
    await engine.recordRoutePrice('replicate', ROUTES.replicate, {
      currency: 'USD',
      components: [{ unit: 'request', unitPriceUsd: 0.01, quantity: { kind: 'field', pointer: '/steps' } }],
      source: { kind: 'recorded', observedAt: '2026-11-12T00:00:00.000Z' },
      notes: [],
    }, context);

    await expect(engine.estimateRouteDefaultsCost('replicate', ROUTES.replicate, context))
      .resolves.toMatchObject({ state: 'computed', amountUsd: 0.04 });
  });
});

describe('cloud generation', () => {
  it('F1: each provider says how Renku Cloud reaches it', () => {
    const engine = createMediaEngine([
      createFalMediaProvider(),
      createWaveSpeedMediaProvider(),
      createReplicateMediaProvider(),
      createElevenLabsMediaProvider(),
      createPikaMediaProvider(),
      createComfyRouterMediaProvider(),
    ]);
    expect(engine.providerIds.map((provider) => [provider, engine.describeProvider(provider).cloudGeneration])).toEqual([
      ['fal-ai', 'provider-mcp'],
      ['wavespeed-ai', 'provider-mcp'],
      ['replicate', 'provider-mcp'],
      ['elevenlabs', 'provider-mcp'],
      ['pika', 'unavailable'],
      ['comfy-router', 'unavailable'],
    ]);
    expect(() => engine.describeProvider('missing')).toThrowError(expect.objectContaining({ code: 'ENGINE_PROVIDER_UNSUPPORTED' }));
  });
});

function falModelSearch(model: string) {
  return {
    models: [{
      endpoint_id: model,
      openapi: {
        paths: { '/acme/still-image': { post: { requestBody: { content: { 'application/json': { schema: RECORDED_SCHEMA } } } } } },
        components: { schemas: {} },
      },
    }],
  };
}

function pikaCatalogRecord(model: string) {
  return {
    api_id: model,
    category: 'image',
    call: { method: 'POST', path: '/v1/media/still' },
    input_schema: RECORDED_SCHEMA,
    display_pricing: { components: [{ role: 'output', unit: { type: 'image', quantity: 1 }, starting_at: { micro_usd: 40000 } }] },
  };
}
