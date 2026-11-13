import { channel } from 'node:diagnostics_channel';
import { Blob } from 'node:buffer';
import type { FalClient } from '@fal-ai/client';
import type {
  JsonValue,
  MediaProvider,
  ProviderCatalogContext,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import {
  findLocalMediaFiles,
  replaceLocalMediaFilesWithValidationUrls,
  substituteLocalMediaFiles,
} from '../../media/local-files.js';
import { readRouteInputSchema } from '../../media/recorded-input-schemas.js';
import { validateJsonSchema } from '../../shared/json-schema-validation.js';
import { downloadProviderOutputs } from '../../shared/downloads.js';
import { EngineError } from '../../shared/errors.js';
import { pollProviderJob } from '../../shared/polling.js';
import { withProviderRetries } from '../../shared/retry.js';
import { createRequestTimeoutFetch } from '../../shared/request-timeout.js';
import { isJsonObject } from '../../shared/json-object.js';
import { loadFalInputSchema } from './metadata.js';
import { buildFalNativeRequest } from './native-request.js';
import { normalizeFalOutput } from './outputs.js';
import { readFalPrice } from './pricing.js';
import type { ProviderDescriptor } from '../../provider-catalog/contracts.js';

const performanceChannel = channel('renku.performance');

export const FAL_AI_PROVIDER: ProviderDescriptor = {
  id: 'fal-ai',
  label: 'Fal.ai',
  environmentVariable: 'FAL_KEY',
  mediaKinds: ['image', 'video', 'audio'],
  temporaryMediaHosts: ['fal.media'],
};

export function createFalMediaProvider(): MediaProvider {
  return {
    id: FAL_AI_PROVIDER.id,
    label: FAL_AI_PROVIDER.label,
    cloudGeneration: 'provider-mcp',
    async readPrice(model, context) {
      return readFalPrice(model, context);
    },
    async readInputSchema(model, context) {
      return loadFalInputSchema(model, context);
    },
    async validate(request, context) {
      validateSeedAudioReferenceCount(request);
      validateJsonSchema({
        provider: 'fal-ai',
        model: request.model,
        schema: await readFalRouteSchema(request.model, context),
        value: replaceLocalMediaFilesWithValidationUrls(request.input),
      });
    },
    promptField() {
      return 'prompt';
    },
    buildNativeRequest(request) {
      return buildFalNativeRequest(request);
    },
    async execute(request, context) {
      requireCredential(request.model, context);
      validateSeedAudioReferenceCount(request);
      const schema = await readFalRouteSchema(request.model, context);
      validateJsonSchema({
        provider: 'fal-ai', model: request.model, schema,
        value: replaceLocalMediaFilesWithValidationUrls(request.input),
      });
      const client = await createClient(context, request.model);
      const input = await uploadLocalFiles(client, request, context);
      validateJsonSchema({
        provider: 'fal-ai',
        model: request.model,
        schema,
        value: input,
      });
      const native = buildFalNativeRequest({ model: request.model, input });
      let submitted: { request_id: string };
      try {
        submitted = await withProviderRetries({
          provider: 'fal-ai', model: request.model, context, maxAttempts: 3,
          classify: classifyRetry,
          operation: () => client.queue.submit(native.endpointId, {
            input: native.input,
            abortSignal: context.signal,
          }),
        });
      } catch (error) {
        throw normalizeError(error, request.model, 'ENGINE_SUBMIT_FAILED');
      }
      return recoverFal(client, request, submitted.request_id, context);
    },
    async recover(request, context) {
      requireCredential(request.model, context);
      return recoverFal(await createClient(context, request.model), request, request.requestId, context);
    },
  };
}

/** The model catalog is public, so a route's schema needs no key. */
function readFalRouteSchema(model: string, context: ProviderCatalogContext): Promise<JsonValue> {
  return readRouteInputSchema({ provider: 'fal-ai', model, context, readCatalogSchema: () => loadFalInputSchema(model, context) });
}

function validateSeedAudioReferenceCount(request: ProviderRequest): void {
  if (request.model !== 'bytedance/seed-audio-1.0') {
    return;
  }
  const referenceCount = findLocalMediaFiles(request.input).length;
  if (referenceCount > 3) {
    throw new EngineError(
      'ENGINE_REQUEST_INVALID',
      'Seed Audio 1.0 accepts at most three local voice references.',
      { provider: 'fal-ai', model: request.model },
    );
  }
}

async function recoverFal(
  client: FalClient,
  request: ProviderRequest,
  requestId: string,
  context: ProviderExecutionContext,
): Promise<ProviderExecutionResult> {
  const endpoint = request.model;
  await pollProviderJob({
    provider: 'fal-ai',
    model: request.model,
    requestId,
    context,
    intervalMs: 3_000,
    poll: () => client.queue.status(endpoint, { requestId, abortSignal: context.signal }),
    pollRetry: { maxAttempts: 3, classify: classifyRetry },
    classify: (status) => status.status === 'COMPLETED' ? 'completed' : 'pending',
    failureMessage: () => 'Fal.ai job failed.',
  });
  let result;
  try {
    result = await withProviderRetries({
      provider: 'fal-ai', model: request.model, context, maxAttempts: 3,
      classify: classifyRetry,
      operation: () => client.queue.result(endpoint, {
        requestId,
        abortSignal: context.signal,
      }),
    });
  } catch (error) {
    throw normalizeError(error, request.model, 'ENGINE_RECOVERY_FAILED', requestId);
  }
  const output = toJsonValue(result.data, request.model, requestId);
  const receipt = readFalReceipt(output, request.model, requestId);
  const urls = normalizeFalOutput(output);
  if (urls.length === 0) {
    throw new EngineError('ENGINE_OUTPUT_INVALID', 'Fal.ai returned no media output.', {
      provider: 'fal-ai', model: request.model, requestId,
    });
  }
  return {
    provider: 'fal-ai',
    model: request.model,
    requestId,
    artifacts: await downloadProviderOutputs({
      provider: 'fal-ai', model: request.model, requestId, urls, context,
    }),
    receipt,
  };
}

function readFalReceipt(output: JsonValue, model: string, requestId: string): JsonValue {
  const draftId = isJsonObject(output) ? output.draft_id : undefined;
  if (draftId === undefined || draftId === null) {
    return { requestId };
  }
  if (typeof draftId !== 'string' || draftId.trim().length === 0) {
    throw new EngineError('ENGINE_OUTPUT_INVALID', 'Fal.ai returned an invalid draft completion id.', {
      provider: 'fal-ai', model, requestId,
    });
  }
  return { requestId, draft_id: draftId };
}

async function createClient(context: ProviderExecutionContext, model: string): Promise<FalClient> {
  try {
    const { createFalClient } = await import('@fal-ai/client');
    return createFalClient({
      credentials: context.credential,
      fetch: createRequestTimeoutFetch({ provider: 'fal-ai', model, context }),
      retry: { maxRetries: 0 },
    });
  } catch (error) {
    throw normalizeError(error, model, 'ENGINE_SUBMIT_FAILED');
  }
}

async function uploadLocalFiles(
  client: FalClient,
  request: ProviderRequest,
  context: ProviderExecutionContext,
): Promise<JsonValue> {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'success';
  try {
    return await substituteLocalMediaFiles(
      request.input,
      'fal-ai',
      request.model,
      async (file) => client.storage.upload(
        new Blob([file.bytes], { type: file.mimeType ?? 'application/octet-stream' }),
      ),
    );
  } catch (error) {
    outcome = 'failure';
    throw error;
  } finally {
    if (started !== undefined) {
      performanceChannel.publish({ package: 'engines', phase: 'upload', durationMs: performance.now() - started, outcome });
    }
  }
}

function requireCredential(model: string, context: ProviderExecutionContext): void {
  if (!context.credential) {
    throw new EngineError('ENGINE_AUTHENTICATION_FAILED', 'Fal.ai credential is required.', {
      provider: 'fal-ai', model,
    });
  }
}

function normalizeError(
  error: unknown,
  model: string,
  fallback: 'ENGINE_SUBMIT_FAILED' | 'ENGINE_RECOVERY_FAILED',
  requestId?: string,
): EngineError {
  const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
  const code = status === 401 || status === 403
    ? 'ENGINE_AUTHENTICATION_FAILED'
    : status === 429
      ? 'ENGINE_RATE_LIMITED'
      : status !== undefined && status >= 400 && status < 500
        ? 'ENGINE_REQUEST_REJECTED'
        : fallback;
  return new EngineError(code, error instanceof Error ? error.message : 'Fal.ai request failed.', {
    provider: 'fal-ai', model, requestId, httpStatus: status,
    retryable: status === 429 || (status !== undefined && status >= 500), cause: error,
  });
}

function classifyRetry(error: unknown): { retryable: boolean; retryAfterMs?: number } {
  const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
  return {
    retryable: status === undefined || status === 429 || status >= 500,
    ...(readRetryAfter(error) === undefined ? {} : { retryAfterMs: readRetryAfter(error) }),
  };
}

function readRetryAfter(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('response' in error)) {
    return undefined;
  }
  const response = error.response;
  if (!(response instanceof Response)) {
    return undefined;
  }
  const value = Number(response.headers.get('retry-after'));
  return Number.isFinite(value) ? Math.max(0, value * 1_000) : undefined;
}

function toJsonValue(value: unknown, model: string, requestId: string): JsonValue {
  try {
    return JSON.parse(JSON.stringify(value)) as JsonValue;
  } catch (error) {
    throw new EngineError('ENGINE_OUTPUT_INVALID', 'Fal.ai returned a non-JSON response.', {
      provider: 'fal-ai', model, requestId, cause: error,
    });
  }
}
