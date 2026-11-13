import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type {
  JsonValue,
  MediaProvider,
  NativeProviderRequest,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../media/contracts.js';
import { replaceLocalMediaFilesWithValidationUrls } from '../media/local-files.js';
import { readRouteInputSchema } from '../media/recorded-input-schemas.js';
import type { RoutePrice } from '../pricing/contracts.js';
import type { ProviderDescriptor } from '../provider-catalog/contracts.js';
import { saveProviderOutputBytes } from '../shared/downloads.js';
import { EngineError } from '../shared/errors.js';
import { validateJsonSchema } from '../shared/json-schema-validation.js';

/**
 * The fictional provider tests compose in place of real ones. Its routes exist
 * nowhere outside tests, it needs no key and no network, and the same request
 * always produces the same output bytes.
 */
export const ACME_PROVIDER_ID = 'acme';

type AcmeMediaKind = 'image' | 'video' | 'audio';

interface AcmeRoute {
  mediaKind: AcmeMediaKind;
  mimeType: string;
  inputSchema: JsonValue;
  price: RoutePrice;
  /** The field the route's prompt goes in; a voice route's text is spoken words, not a prompt. */
  promptField: string | null;
}

const PRICE_SOURCE = { kind: 'providerApi', url: 'https://acme.invalid/pricing', observedAt: '2026-01-01T00:00:00.000Z' } as const;

const ACME_ROUTES: Readonly<Record<string, AcmeRoute>> = {
  'image-basic': {
    mediaKind: 'image',
    mimeType: 'image/png',
    promptField: 'prompt',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['prompt'],
      properties: {
        prompt: { type: 'string', minLength: 1, maxLength: 4000 },
        image_size: { type: 'string', enum: ['square', 'landscape', 'portrait'], default: 'square' },
        num_images: { type: 'integer', minimum: 1, maximum: 4, default: 1 },
        reference_image_urls: { type: 'array', maxItems: 4, items: { type: 'string', format: 'uri' } },
        seed: { type: 'integer', minimum: 0 },
      },
    },
    price: {
      currency: 'USD',
      components: [{ unit: 'image', unitPriceUsd: 0.02, quantity: { kind: 'field', pointer: '/num_images', default: 1 } }],
      source: PRICE_SOURCE,
      notes: [],
    },
  },
  'video-basic': {
    mediaKind: 'video',
    mimeType: 'video/mp4',
    promptField: 'prompt',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['prompt'],
      properties: {
        prompt: { type: 'string', minLength: 1, maxLength: 4000 },
        duration: { type: 'integer', enum: [4, 8], default: 4 },
        image_url: { type: 'string', format: 'uri' },
        seed: { type: 'integer', minimum: 0 },
      },
    },
    price: {
      currency: 'USD',
      components: [{ unit: 'second', unitPriceUsd: 0.1, quantity: { kind: 'field', pointer: '/duration', default: 4 } }],
      source: PRICE_SOURCE,
      notes: [],
    },
  },
  'voice-basic': {
    mediaKind: 'audio',
    mimeType: 'audio/wav',
    promptField: null,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['text', 'voice_id'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 5000 },
        voice_id: { type: 'string', minLength: 1 },
        seed: { type: 'integer', minimum: 0 },
      },
    },
    price: {
      currency: 'USD',
      components: [{ unit: 'character', unitPriceUsd: 0.0002, quantity: { kind: 'characters', pointer: '/text' } }],
      source: PRICE_SOURCE,
      notes: [],
    },
  },
};

/** The models the `acme` provider serves; a route is written `acme/<model>`. */
export const ACME_MODELS: readonly string[] = Object.freeze(Object.keys(ACME_ROUTES));

/**
 * The fictional providers' descriptors, for tests that compose a provider list:
 * `acme` makes images, video and audio and serves the `acme` media provider;
 * `globex` makes 3D models and has a key but no media provider, like a
 * Location World provider.
 */
export const FICTIONAL_PROVIDER_DESCRIPTORS: readonly ProviderDescriptor[] = Object.freeze([
  {
    id: ACME_PROVIDER_ID,
    label: 'Acme',
    environmentVariable: 'ACME_API_KEY',
    mediaKinds: ['image', 'video', 'audio'],
    temporaryMediaHosts: ['files.acme.test'],
  },
  {
    id: 'globex',
    label: 'Globex',
    environmentVariable: 'GLOBEX_API_KEY',
    mediaKinds: ['model'],
    temporaryMediaHosts: [],
  },
]);

export function createAcmeMediaProvider(): MediaProvider {
  return {
    id: ACME_PROVIDER_ID,
    label: 'Acme',
    cloudGeneration: 'provider-mcp',
    async readPrice(model) {
      return requireRoute(model).price;
    },
    async readInputSchema(model) {
      return requireRoute(model).inputSchema;
    },
    async validate(request, context) {
      validateJsonSchema({
        provider: ACME_PROVIDER_ID,
        model: request.model,
        schema: await readRouteInputSchema({
          provider: ACME_PROVIDER_ID,
          model: request.model,
          context,
          readCatalogSchema: async () => requireRoute(request.model).inputSchema,
        }),
        value: replaceLocalMediaFilesWithValidationUrls(request.input),
      });
    },
    promptField(model) {
      return requireRoute(model).promptField;
    },
    buildNativeRequest(request) {
      return buildAcmeNativeRequest(request);
    },
    async execute(request, context) {
      await this.validate(request, context);
      return await writeAcmeOutputs(request, context);
    },
  };
}

/** What the acme provider's own tools take: the route and its input. */
function buildAcmeNativeRequest(request: ProviderRequest): NativeProviderRequest {
  return { model: request.model, input: request.input };
}

function requireRoute(model: string): AcmeRoute {
  const route = Object.hasOwn(ACME_ROUTES, model) ? ACME_ROUTES[model] : undefined;
  if (!route) {
    throw new EngineError('ENGINE_INPUT_SCHEMA_UNAVAILABLE', `The acme provider has no route ${model}.`, {
      provider: ACME_PROVIDER_ID,
      model,
      details: { models: [...ACME_MODELS] },
    });
  }
  return route;
}

async function writeAcmeOutputs(request: ProviderRequest, context: ProviderExecutionContext): Promise<ProviderExecutionResult> {
  const route = requireRoute(request.model);
  const digest = createHash('sha256').update(stableJson(buildAcmeNativeRequest(request))).digest();
  const requestId = `acme_${digest.toString('hex').slice(0, 16)}`;
  const artifacts = [];
  for (let index = 0; index < outputCount(route, request.input); index += 1) {
    artifacts.push(await saveProviderOutputBytes({
      provider: ACME_PROVIDER_ID,
      model: request.model,
      requestId,
      bytes: acmeOutputBytes(route.mediaKind, digest, index),
      mimeType: route.mimeType,
      index,
      context,
    }));
  }
  return { provider: ACME_PROVIDER_ID, model: request.model, requestId, artifacts, receipt: { requestId, status: 'completed' } };
}

function outputCount(route: AcmeRoute, input: JsonValue): number {
  const count = route.mediaKind === 'image' && isRecord(input) ? input.num_images : undefined;
  return typeof count === 'number' ? count : 1;
}

/** Small files of the route's kind: a one-pixel PNG, a tenth of a second of silent WAV, an MP4 container with no tracks. */
function acmeOutputBytes(mediaKind: AcmeMediaKind, digest: Buffer, index: number): Uint8Array {
  const seed = Buffer.from([digest[0]!, digest[1]!, (digest[2]! + index) % 256]);
  const writers: Record<AcmeMediaKind, (seed: Buffer) => Buffer> = { image: onePixelPng, audio: silentWav, video: emptyMp4 };
  return writers[mediaKind](seed);
}

function onePixelPng(rgb: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat([Buffer.from([0]), rgb]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

function silentWav(seed: Buffer): Buffer {
  const samples = Buffer.alloc(800 + seed[2]!, 0x80);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

function emptyMp4(seed: Buffer): Buffer {
  const fileType = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom', 'ascii'), Buffer.from([0, 0, 2, 0]), Buffer.from('isommp41', 'ascii')]);
  const free = Buffer.concat([Buffer.from([0, 0, 0, 8 + seed.length]), Buffer.from('free', 'ascii'), seed]);
  return Buffer.concat([fileType, free]);
}

function stableJson(value: JsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key]!)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function isRecord(value: JsonValue): value is { [key: string]: JsonValue } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
