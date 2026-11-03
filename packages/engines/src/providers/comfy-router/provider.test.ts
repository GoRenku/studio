import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryProviderMetadataCache } from '../../shared/metadata-cache.js';
import { createMediaEngine } from '../../media/engine.js';
import type { JsonValue, ProviderExecutionContext } from '../../media/contracts.js';
import { createComfyRouterMediaProvider } from './provider.js';

const VIDEO_MODEL = 'acme/motion-1';
const IMAGE_MODEL = 'acme/still-1';
const AUDIO_MODEL = 'acme/voice-1';
const ROUTER = 'https://api.comfy.org/v2/models';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(120).fill(7)]);
const MP4 = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 1, 2, 3, 4]);
const MP3 = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 1]);
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (directory) => fs.rm(directory, { recursive: true, force: true }),
  ));
});

describe('Comfy Router metadata', () => {
  it('reads the request body schema with its components using the API key', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(openApi(VIDEO_MODEL, ['video', 'audio'])));
    const context = await providerContext(fetchMock);

    const schema = await createMediaEngine([createComfyRouterMediaProvider()])
      .readInputSchema('comfy-router', VIDEO_MODEL, context);

    expect(schema).toMatchObject({ $ref: '#/components/schemas/MotionInput', components: { schemas: { MotionInput: expect.any(Object) } } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${ROUTER}/${VIDEO_MODEL}/openapi.json`);
    expect(new Headers(init?.headers).get('x-api-key')).toBe('comfyui-secret');
  });

  it('rejects a model that declares no image, video, or audio output', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(openApi(VIDEO_MODEL, ['text'])));
    await expect(createComfyRouterMediaProvider().readInputSchema!(VIDEO_MODEL, await providerContext(fetchMock)))
      .rejects.toMatchObject({ code: 'ENGINE_METADATA_INVALID' });
  });

  it.each(['', 'acme', 'acme/motion-1/extra', '../motion', 'acme/..', 'acme/motion?x=1', 'acme\\motion'])(
    'rejects inexact model id %j before any request',
    async (model) => {
      const fetchMock = vi.fn<typeof fetch>();
      await expect(createComfyRouterMediaProvider().readInputSchema!(model, await providerContext(fetchMock)))
        .rejects.toMatchObject({ code: 'ENGINE_REQUEST_INVALID' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe('Comfy Router execution', () => {
  it('embeds local media, queues with one idempotency key, honours Retry-After, and keeps only video output', async () => {
    const directory = await makeTemporaryDirectory();
    const framePath = path.join(directory, 'first-frame.png');
    await fs.writeFile(framePath, PNG);
    let submits = 0;
    let polls = 0;
    const fetchMock = routerFetch(VIDEO_MODEL, ['video', 'audio'], {
      submit: () => {
        submits += 1;
        return submits === 1
          ? Response.json({ detail: 'busy' }, { status: 503, headers: { 'x-comfy-error-type': 'service_unavailable', 'retry-after': '1' } })
          : Response.json({ request_id: 'req-1', status: 'IN_QUEUE' }, { status: 201 });
      },
      status: () => {
        polls += 1;
        return Response.json(
          { request_id: 'req-1', status: polls === 1 ? 'IN_PROGRESS' : 'COMPLETED' },
          { headers: { 'retry-after': '7' } },
        );
      },
      result: () => Response.json({
        content: {
          video_url: 'https://cdn.example/out.mp4?sig=1',
          last_frame_url: 'https://cdn.example/last.png',
        },
      }),
      downloads: {
        'https://cdn.example/out.mp4?sig=1': () => new Response(MP4, { headers: { 'content-type': 'video/mp4' } }),
        'https://cdn.example/last.png': () => new Response(PNG, { headers: { 'content-type': 'image/png' } }),
      },
    });
    const context = await providerContext(fetchMock);
    const request = {
      model: VIDEO_MODEL,
      input: { prompt: 'A slow dolly in.', image: { $file: framePath, reviewLabel: 'First frame' } },
    };

    const result = await createComfyRouterMediaProvider().execute(request, context);

    const submitCalls = fetchMock.mock.calls.filter(([url]) => String(url) === `${ROUTER}/${VIDEO_MODEL}/requests`);
    expect(submitCalls).toHaveLength(2);
    const keys = submitCalls.map(([, init]) => new Headers(init?.headers).get('idempotency-key'));
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(new Headers(submitCalls[0]![1]?.headers).get('x-api-key')).toBe('comfyui-secret');
    expect(JSON.parse(String(submitCalls[1]![1]?.body))).toEqual({
      prompt: 'A slow dolly in.',
      image: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
    });
    expect(context.sleep).toHaveBeenCalledWith(7_000, expect.anything());
    expect(result).toMatchObject({
      provider: 'comfy-router',
      model: VIDEO_MODEL,
      requestId: 'req-1',
      receipt: { requestId: 'req-1', status: 'completed', mediaType: 'video' },
    });
    expect(result.artifacts).toEqual([expect.objectContaining({ mimeType: 'video/mp4', byteLength: MP4.byteLength })]);
    expect(await fs.readdir(context.outputDirectory)).toEqual([path.basename(result.artifacts[0]!.path)]);
    expect(JSON.stringify(result)).not.toContain('https://');
  });

  it('saves inline base64 image output and ignores other text', async () => {
    const fetchMock = routerFetch(IMAGE_MODEL, ['image', 'text'], {
      result: () => Response.json({
        candidates: [{
          content: {
            parts: [
              { text: 'Here is your image.' },
              { inlineData: { mimeType: 'image/png', data: Buffer.from(PNG).toString('base64') } },
            ],
          },
        }],
      }),
    });
    const context = await providerContext(fetchMock);

    const result = await createComfyRouterMediaProvider().execute({ model: IMAGE_MODEL, input: { prompt: 'A lamp.' } }, context);

    expect(result.artifacts).toEqual([expect.objectContaining({ mimeType: 'image/png', byteLength: PNG.byteLength })]);
    expect(result.artifacts[0]!.path.endsWith('.png')).toBe(true);
  });

  it('saves a result returned as media bytes', async () => {
    const fetchMock = routerFetch(AUDIO_MODEL, ['audio'], {
      result: () => new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }),
    });
    const result = await createComfyRouterMediaProvider()
      .execute({ model: AUDIO_MODEL, input: { prompt: 'Hello.' } }, await providerContext(fetchMock));

    expect(result.artifacts).toEqual([expect.objectContaining({ mimeType: 'audio/mpeg', byteLength: MP3.byteLength })]);
  });

  it('types a download labelled as generic binary from its bytes', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {
      result: () => Response.json({ video: { url: 'https://cdn.example/clip' } }),
      downloads: {
        'https://cdn.example/clip': () => new Response(MP4, { headers: { 'content-type': 'application/octet-stream' } }),
      },
    });
    const result = await createComfyRouterMediaProvider()
      .execute({ model: VIDEO_MODEL, input: { prompt: 'Rain.' } }, await providerContext(fetchMock));

    expect(result.artifacts).toEqual([expect.objectContaining({ mimeType: 'video/mp4' })]);
    expect(result.artifacts[0]!.path.endsWith('.mp4')).toBe(true);
  });

  it('skips a link that cannot be downloaded when the declared media is found', async () => {
    const fetchMock = routerFetch(IMAGE_MODEL, ['image'], {
      result: () => Response.json({ links: { polling: 'https://partner.example/status' }, data: [{ url: 'https://cdn.example/a.png' }] }),
      downloads: {
        'https://partner.example/status': () => new Response('denied', { status: 401 }),
        'https://cdn.example/a.png': () => new Response(PNG, { headers: { 'content-type': 'image/png' } }),
      },
    });
    const result = await createComfyRouterMediaProvider()
      .execute({ model: IMAGE_MODEL, input: { prompt: 'A cup.' } }, await providerContext(fetchMock));

    expect(result.artifacts).toEqual([expect.objectContaining({ mimeType: 'image/png' })]);
  });

  it('fails when the result holds no media of the declared kind', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {
      result: () => Response.json({ data: [{ url: 'https://cdn.example/a.png' }] }),
      downloads: {
        'https://cdn.example/a.png': () => new Response(PNG, { headers: { 'content-type': 'image/png' } }),
      },
    });
    const context = await providerContext(fetchMock);
    await expect(createComfyRouterMediaProvider().execute({ model: VIDEO_MODEL, input: { prompt: 'Rain.' } }, context))
      .rejects.toMatchObject({ code: 'ENGINE_OUTPUT_INVALID', requestId: 'req-1' });
    expect(await fs.readdir(context.outputDirectory)).toEqual([]);
  });

  it('reports a finished request that carries an error bucket', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {
      status: () => Response.json({ request_id: 'req-1', status: 'COMPLETED', error_type: 'content_policy_violation' }),
    });
    await expect(createComfyRouterMediaProvider()
      .execute({ model: VIDEO_MODEL, input: { prompt: 'Rain.' } }, await providerContext(fetchMock)))
      .rejects.toMatchObject({
        code: 'ENGINE_REQUEST_REJECTED',
        requestId: 'req-1',
        details: { errorType: 'content_policy_violation' },
      });
  });

  it('reports field validation without echoing the submitted input', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {
      submit: () => Response.json(
        { detail: [{ loc: ['body', 'duration'], msg: 'Input should be less than 16', type: 'less_than', input: 'secret-input' }] },
        { status: 422, headers: { 'x-comfy-error-type': 'invalid_input', 'x-comfy-request-id': 'router-7' } },
      ),
    });
    const error = await createComfyRouterMediaProvider()
      .execute({ model: VIDEO_MODEL, input: { prompt: 'Rain.' } }, await providerContext(fetchMock))
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: 'ENGINE_REQUEST_INVALID',
      httpStatus: 422,
      message: expect.stringContaining('body.duration: Input should be less than 16'),
      details: { errorType: 'invalid_input', routerRequestId: 'router-7' },
    });
    expect(JSON.stringify((error as { details: JsonValue }).details)).not.toContain('secret-input');
  });

  it('rejects a request the schema refuses before submitting', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {});
    await expect(createComfyRouterMediaProvider()
      .execute({ model: VIDEO_MODEL, input: { duration: 5 } }, await providerContext(fetchMock)))
      .rejects.toMatchObject({ code: 'ENGINE_REQUEST_INVALID' });
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/requests'))).toBe(false);
  });

  it('recovers a known request id without submitting again', async () => {
    const fetchMock = routerFetch(VIDEO_MODEL, ['video'], {
      result: () => Response.json({ video: { url: 'https://cdn.example/out.mp4' } }),
      downloads: {
        'https://cdn.example/out.mp4': () => new Response(MP4, { headers: { 'content-type': 'video/mp4' } }),
      },
    });
    const result = await createComfyRouterMediaProvider().recover!(
      { model: VIDEO_MODEL, input: { prompt: 'Rain.' }, requestId: 'req-1' },
      await providerContext(fetchMock),
    );

    expect(result).toMatchObject({ requestId: 'req-1', artifacts: [expect.objectContaining({ mimeType: 'video/mp4' })] });
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/requests'))).toBe(false);
  });
});

describe('Comfy Router cost quotes', () => {
  it.each([
    [{ source: 'exact', amount: '0.04' }, 0.04],
    [{ source: 'free', amount: '0' }, 0],
    [{ source: 'estimated', min_amount: '0.1', max_amount: '0.25' }, 0.25],
  ])('reads %j', async (estimate, amountUsd) => {
    const fetchMock = estimateFetch({ currency: 'USD', provider: 'acme', model: IMAGE_MODEL, pricing_as_of: '2026-11-01T00:00:00Z', ...estimate });
    const quote = await createComfyRouterMediaProvider().quoteCost!(IMAGE_MODEL, { prompt: 'A cup.' }, await providerContext(fetchMock));

    expect(quote).toEqual({ amountUsd, sourceUrl: `${ROUTER}/${IMAGE_MODEL}/estimate` });
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url) === `${ROUTER}/${IMAGE_MODEL}/estimate`)!;
    expect(JSON.parse(String(init?.body))).toEqual({ prompt: 'A cup.' });
    expect(new Headers(init?.headers).get('x-api-key')).toBe('comfyui-secret');
  });

  it('has no figure for an unknown estimate', async () => {
    const fetchMock = estimateFetch({ source: 'unknown', reason: 'not_quotable' });
    await expect(createComfyRouterMediaProvider().quoteCost!(IMAGE_MODEL, {}, await providerContext(fetchMock)))
      .rejects.toMatchObject({ code: 'ENGINE_PRICE_INVALID', message: expect.stringContaining('not_quotable') });
  });
});

function estimateFetch(estimate: JsonValue) {
  return vi.fn<typeof fetch>(async (resource) => String(resource).endsWith('/openapi.json')
    ? Response.json(openApi(IMAGE_MODEL, ['image']))
    : Response.json(estimate));
}

function routerFetch(
  model: string,
  outputModalities: string[],
  handlers: {
    submit?: () => Response;
    status?: () => Response;
    result?: () => Response;
    downloads?: Record<string, () => Response>;
  },
) {
  return vi.fn<typeof fetch>(async (resource) => {
    const url = String(resource);
    if (url === `${ROUTER}/${model}/openapi.json`) {
      return Response.json(openApi(model, outputModalities));
    }
    if (url === `${ROUTER}/${model}/requests`) {
      return handlers.submit?.() ?? Response.json({ request_id: 'req-1', status: 'IN_QUEUE' }, { status: 201 });
    }
    if (url === `${ROUTER}/${model}/requests/req-1/status`) {
      return handlers.status?.() ?? Response.json({ request_id: 'req-1', status: 'COMPLETED' });
    }
    if (url === `${ROUTER}/${model}/requests/req-1`) {
      return handlers.result?.() ?? Response.json({});
    }
    const download = handlers.downloads?.[url];
    if (download) {
      return download();
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

function openApi(model: string, outputModalities: string[]): JsonValue {
  return {
    openapi: '3.0.2',
    'x-comfy-router-model-id': model,
    'x-comfy-router-output-modalities': outputModalities,
    paths: {
      [`/v2/models/${model}`]: {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/MotionInput' } } },
          },
        },
      },
    },
    components: {
      schemas: {
        MotionInput: {
          type: 'object',
          required: ['prompt'],
          properties: {
            prompt: { type: 'string' },
            image: { type: 'string', format: 'uri' },
            duration: { type: 'integer', maximum: 15 },
          },
        },
      },
    },
  };
}

async function providerContext(fetchMock: typeof fetch): Promise<ProviderExecutionContext> {
  return {
    credential: 'comfyui-secret',
    metadataCache: createMemoryProviderMetadataCache(),
    fetch: fetchMock,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 60_000,
    outputDirectory: await makeTemporaryDirectory(),
    sleep: vi.fn(async () => undefined),
    random: () => 0,
  };
}

async function makeTemporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-comfy-router-provider-'));
  temporaryDirectories.push(directory);
  return directory;
}
