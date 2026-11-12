import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonValue, MediaProvider, ProviderExecutionContext } from '../media/contracts.js';
import { createMediaEngine } from '../media/engine.js';
import { createMemoryProviderMetadataCache } from '../shared/metadata-cache.js';

const sdk = vi.hoisted(() => ({
  falSubmit: vi.fn(),
  falStatus: vi.fn(),
  falResult: vi.fn(),
  replicateCreate: vi.fn(),
  replicateGet: vi.fn(),
  speech: vi.fn(),
  dialogue: vi.fn(),
  music: vi.fn(),
}));

vi.mock('@fal-ai/client', () => ({
  ApiError: class ApiError extends Error {},
  createFalClient: () => ({
    storage: { upload: vi.fn() },
    queue: { submit: sdk.falSubmit, status: sdk.falStatus, result: sdk.falResult },
  }),
}));

vi.mock('replicate', () => ({
  default: class Replicate {
    predictions = { create: sdk.replicateCreate, get: sdk.replicateGet };
    files = { create: vi.fn() };
  },
}));

vi.mock('@elevenlabs/elevenlabs-js', () => ({
  ElevenLabsClient: class ElevenLabsClient {
    textToSpeech = { convert: sdk.speech };
    textToDialogue = { convert: sdk.dialogue };
    music = { compose: sdk.music };
  },
}));

import { createElevenLabsMediaProvider } from './elevenlabs/index.js';
import { createFalMediaProvider } from './fal-ai/index.js';
import { createReplicateMediaProvider } from './replicate/index.js';
import { createWaveSpeedMediaProvider } from './wavespeed/index.js';
import { createPikaMediaProvider } from './pika/index.js';
import { createComfyRouterMediaProvider } from './comfy-router/index.js';

const REFERENCE_LINK = 'https://links.example/provider-input/reference';
const OUTPUT_LINK = 'https://outputs.example/output.png';

/**
 * The native request another app sends for a review is exactly what
 * `execute` sends through the provider's SDK or API for the same request.
 */
describe('native requests', () => {
  beforeEach(() => vi.clearAllMocks());

  it('fal.ai: the native request is the endpoint and input execute submits to the queue', async () => {
    sdk.falSubmit.mockResolvedValue({ request_id: 'fal_job_1' });
    sdk.falStatus.mockResolvedValue({ status: 'COMPLETED' });
    sdk.falResult.mockResolvedValue({ data: { images: [{ url: OUTPUT_LINK }] } });
    const request = { model: 'fixture/image', input: { prompt: 'A stone arch', image_url: REFERENCE_LINK } };
    const { native, context } = await nativeAndExecute(createFalMediaProvider(), request, falCatalog);

    expect(native).toEqual({ endpointId: 'fixture/image', input: request.input });
    expect(sdk.falSubmit).toHaveBeenCalledWith(native.endpointId, { input: native.input, abortSignal: context.signal });
  });

  it('Replicate: the native request is the model and input execute creates the prediction with', async () => {
    sdk.replicateCreate.mockResolvedValue({ id: 'prediction_1' });
    sdk.replicateGet.mockResolvedValue({ id: 'prediction_1', status: 'succeeded', output: OUTPUT_LINK });
    const request = { model: 'owner/future-model', input: { prompt: 'A stone arch', image: REFERENCE_LINK } };
    const { native, context } = await nativeAndExecute(createReplicateMediaProvider(), request, replicateCatalog);

    expect(native).toEqual({ model: 'owner/future-model', input: request.input });
    expect(sdk.replicateCreate).toHaveBeenCalledWith({ ...native, signal: context.signal });
  });

  it('Replicate: a pinned version is the native request\'s version', async () => {
    const provider = createReplicateMediaProvider();
    expect(provider.buildNativeRequest!({ model: 'owner/future-model:abc123', input: { prompt: 'A stone arch' } }))
      .toEqual({ version: 'abc123', input: { prompt: 'A stone arch' } });
  });

  it('WaveSpeed: the native request is the route and the body execute posts to it', async () => {
    const request = { model: 'future/image-model', input: { prompt: 'A stone arch', image: REFERENCE_LINK } };
    const posted: { url: string; body: string }[] = [];
    const { native } = await nativeAndExecute(createWaveSpeedMediaProvider(), request, async (url, init) => {
      if (url === 'https://api.wavespeed.ai/api/v3/models') {
        return Response.json(waveSpeedCatalog());
      }
      if (init?.method === 'POST') {
        posted.push({ url, body: String(init.body) });
        return Response.json({ data: { id: 'task_1' } });
      }
      if (url.endsWith('/predictions/task_1/result')) {
        return Response.json({ data: { id: 'task_1', status: 'completed', outputs: [OUTPUT_LINK] } });
      }
      return null;
    });

    expect(native).toEqual({ model: 'future/image-model', input: request.input });
    expect(posted).toEqual([{ url: `https://api.wavespeed.ai/api/v3/${native.model}`, body: JSON.stringify(native.input) }]);
  });

  it('ElevenLabs: speech, dialogue and music native requests are the SDK requests execute sends', async () => {
    sdk.speech.mockImplementation(async () => audioStream());
    sdk.dialogue.mockImplementation(async () => audioStream());
    sdk.music.mockImplementation(async () => audioStream());
    const provider = createElevenLabsMediaProvider();

    const speech = await nativeAndExecute(provider, {
      model: 'future_tts_model',
      input: { text: 'Welcome.', voice: 'voice_1', output_format: 'mp3_44100_128', voice_settings: { stability: 0.4 } },
    }, noCatalog);
    const { voiceId, ...speechBody } = speech.native;
    expect(speech.native).toEqual({ voiceId: 'voice_1', text: 'Welcome.', modelId: 'future_tts_model', outputFormat: 'mp3_44100_128', voiceSettings: { stability: 0.4 } });
    expect(sdk.speech).toHaveBeenCalledWith(voiceId, expect.objectContaining(speechBody), { abortSignal: speech.context.signal });
    expect(JSON.parse(JSON.stringify(sdk.speech.mock.calls[0]![1]))).toEqual(speechBody);

    const dialogue = await nativeAndExecute(provider, {
      model: 'future_tts_model/text-to-dialogue',
      input: { inputs: [{ text: 'Not yet.', voice: 'voice_b' }], output_format: 'mp3_44100_128', seed: 7 },
    }, noCatalog);
    expect(dialogue.native).toEqual({ inputs: [{ text: 'Not yet.', voiceId: 'voice_b' }], modelId: 'future_tts_model', outputFormat: 'mp3_44100_128', seed: 7 });
    expect(JSON.parse(JSON.stringify(sdk.dialogue.mock.calls[0]![0]))).toEqual(dialogue.native);

    const music = await nativeAndExecute(provider, { model: 'music_v1', input: { prompt: 'Low strings.', music_length_ms: 10_000 } }, noCatalog);
    expect(music.native).toEqual({ prompt: 'Low strings.', musicLengthMs: 10_000, modelId: 'music_v1' });
    expect(JSON.parse(JSON.stringify(sdk.music.mock.calls[0]![0]))).toEqual(music.native);
  });

  it('Pika and Comfy Router have no native request another app can send', async () => {
    const engine = createMediaEngine([createPikaMediaProvider(), createComfyRouterMediaProvider()]);
    const context = executionContext(os.tmpdir(), async () => { throw new Error('No catalog read is expected.'); });
    for (const provider of ['pika', 'comfy-router']) {
      expect(() => engine.buildNativeRequest(provider, { model: 'fixture/image', input: { prompt: 'A stone arch' } }, context))
        .toThrowError(expect.objectContaining({ code: 'ENGINE_NATIVE_REQUEST_UNSUPPORTED', provider }));
    }
  });
});

type FetchInit = Parameters<typeof fetch>[1];
type CatalogResponder = (url: string, init: FetchInit) => Promise<Response | null>;

async function nativeAndExecute(provider: MediaProvider, request: { model: string; input: JsonValue }, catalog: CatalogResponder) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-native-request-'));
  const context = executionContext(directory, catalog);
  const engine = createMediaEngine([provider]);
  const native = await engine.buildNativeRequest(provider.id, request, context);
  await engine.execute(provider.id, request, context);
  return { native, context };
}

function executionContext(outputDirectory: string, catalog: CatalogResponder): ProviderExecutionContext {
  return {
    credential: 'provider-secret',
    metadataCache: createMemoryProviderMetadataCache(),
    fetch: (async (url: Parameters<typeof fetch>[0], init?: FetchInit) => {
      const value = String(url);
      if (value === OUTPUT_LINK) {
        return new Response(new TextEncoder().encode('pixels'), { headers: { 'content-type': 'image/png' } });
      }
      const answer = await catalog(value, init);
      if (!answer) {
        throw new Error(`Unexpected request: ${value}`);
      }
      return answer;
    }) as typeof fetch,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 10_000,
    outputDirectory,
    sleep: async () => undefined,
    random: () => 0,
  };
}

const noCatalog: CatalogResponder = async () => null;

const falCatalog: CatalogResponder = async (url) => url.startsWith('https://api.fal.ai/v1/models')
  ? Response.json({
      models: [{
        endpoint_id: new URL(url).searchParams.get('endpoint_id'),
        openapi: {
          paths: { '/provider/inference': { post: { requestBody: { content: { 'application/json': { schema: imageSchema('image_url') } } } } } },
          components: { schemas: {} },
        },
      }],
      has_more: false,
      next_cursor: null,
    })
  : null;

const replicateCatalog: CatalogResponder = async (url) => url === 'https://api.replicate.com/v1/models/owner/future-model'
  ? Response.json({ latest_version: { openapi_schema: { components: { schemas: { Input: imageSchema('image') } } } } })
  : null;

function waveSpeedCatalog() {
  return {
    data: [{
      model_id: 'future/image-model',
      api_schema: { api_schemas: [{ type: 'model_run', method: 'POST', request_schema: imageSchema('image') }] },
    }],
  };
}

function imageSchema(referenceField: string) {
  return {
    type: 'object',
    required: ['prompt'],
    properties: { prompt: { type: 'string' }, [referenceField]: { type: 'string', format: 'uri' } },
  };
}

function audioStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('audio'));
      controller.close();
    },
  });
}
