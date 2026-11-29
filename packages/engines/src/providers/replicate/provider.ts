import { channel } from 'node:diagnostics_channel';
import { Blob } from 'node:buffer';
import type Replicate from 'replicate';
import type { Prediction } from 'replicate';
import type {
  JsonValue,
  MediaProvider,
  ProviderCatalogContext,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import {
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
import { loadReplicateInputSchema } from './metadata.js';
import { buildReplicateNativeRequest } from './native-request.js';
import { normalizeReplicateOutput } from './outputs.js';
import type { ProviderDescriptor } from '../../provider-catalog/contracts.js';

const performanceChannel = channel('renku.performance');

export const REPLICATE_PROVIDER: ProviderDescriptor = {
  id: 'replicate',
  label: 'Replicate',
  environmentVariable: 'REPLICATE_API_TOKEN',
  mediaKinds: ['image', 'video', 'audio'],
  temporaryMediaHosts: ['replicate.delivery'],
};

export function createReplicateMediaProvider(): MediaProvider {
  return {
    id: REPLICATE_PROVIDER.id,
    label: REPLICATE_PROVIDER.label,
    cloudGeneration: 'provider-mcp',
    async readInputSchema(model, context) {
      return loadReplicateInputSchema(model, context);
    },
    async validate(request, context) {
      validateJsonSchema({
        provider: 'replicate',
        model: request.model,
        schema: await readReplicateRouteSchema(request.model, context),
        value: replaceLocalMediaFilesWithValidationUrls(request.input),
      });
    },
    promptField() {
      return 'prompt';
    },
    buildNativeRequest(request) {
      return buildReplicateNativeRequest(request);
    },
    async execute(request, context) {
      requireCredential(request.model, context);
      await this.validate(request, context);
      const client = await createClient(context, request.model);
      const input = await uploadLocalFiles(client, request, context);
      validateJsonSchema({
        provider: 'replicate',
        model: request.model,
        schema: await readReplicateRouteSchema(request.model, context),
        value: input,
      });
      const native = buildReplicateNativeRequest({ model: request.model, input });
      let prediction: Prediction;
      try {
        prediction = await withProviderRetries({
          provider: 'replicate',
          model: request.model,
          context,
          maxAttempts: 3,
          classify: classifyRetry,
          operation: () => client.predictions.create({
            ...native,
            signal: context.signal,
          }),
        });
      } catch (error) {
        throw normalizeError(error, request.model, 'ENGINE_SUBMIT_FAILED');
      }
      return recoverPrediction(client, request, prediction.id, context);
    },
    async recover(request, context) {
      requireCredential(request.model, context);
      return recoverPrediction(await createClient(context, request.model), request, request.requestId, context);
    },
  };
}

function readReplicateRouteSchema(model: string, context: ProviderCatalogContext): Promise<JsonValue> {
  return readRouteInputSchema({ provider: 'replicate', model, context, readCatalogSchema: () => loadReplicateInputSchema(model, context) });
}

async function recoverPrediction(
  client: Replicate,
  request: ProviderRequest,
  requestId: string,
  context: ProviderExecutionContext,
): Promise<ProviderExecutionResult> {
  let completed: Prediction;
  try {
    completed = await pollProviderJob({
      provider: 'replicate', model: request.model, requestId, context,
      intervalMs: 1_000,
      poll: () => client.predictions.get(requestId, { signal: context.signal }),
      pollRetry: { maxAttempts: 3, classify: classifyRetry },
      classify: (prediction) => {
        if (prediction.status === 'succeeded') {
          return 'completed';
        }
        if (prediction.status === 'failed' || prediction.status === 'canceled') {
          return 'failed';
        }
        return 'pending';
      },
      failureMessage: (prediction) => typeof prediction.error === 'string'
        ? prediction.error
        : 'Replicate prediction failed.',
    });
  } catch (error) {
    if (error instanceof EngineError) {
      throw error;
    }
    throw normalizeError(error, request.model, 'ENGINE_RECOVERY_FAILED', requestId);
  }
  const urls = normalizeReplicateOutput(completed.output);
  if (urls.length === 0) {
    throw new EngineError('ENGINE_OUTPUT_INVALID', 'Replicate returned no media output.', {
      provider: 'replicate', model: request.model, requestId,
    });
  }
  return {
    provider: 'replicate', model: request.model, requestId,
    artifacts: await downloadProviderOutputs({
      provider: 'replicate', model: request.model, requestId, urls, context,
    }),
    receipt: {
      requestId,
      status: completed.status,
      ...(toJsonValue(completed.metrics) === undefined ? {} : { metrics: toJsonValue(completed.metrics)! }),
    },
  };
}

async function createClient(context: ProviderExecutionContext, model: string): Promise<Replicate> {
  try {
    const { default: Replicate } = await import('replicate');
    return new Replicate({
      auth: context.credential,
      fetch: createRequestTimeoutFetch({ provider: 'replicate', model, context }),
    });
  } catch (error) {
    throw normalizeError(error, model, 'ENGINE_SUBMIT_FAILED');
  }
}

async function uploadLocalFiles(
  client: Replicate,
  request: ProviderRequest,
  context: ProviderExecutionContext,
): Promise<JsonValue> {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'success';
  try {
    return await substituteLocalMediaFiles(
      request.input, 'replicate', request.model,
      async (file) => {
        const uploaded = await client.files.create(
          new Blob([file.bytes], { type: file.mimeType ?? 'application/octet-stream' }),
          undefined,
          { signal: context.signal },
        );
        const url = uploaded.urls?.get;
        if (!url) {
          throw new Error('Replicate upload returned no URL.');
        }
        return url;
      },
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

function classifyRetry(error: unknown): { retryable: boolean; retryAfterMs?: number } {
  const status = readStatus(error);
  return {
    retryable: status === 429 || (status !== undefined && status >= 500),
    ...(readRetryAfter(error) === undefined ? {} : { retryAfterMs: readRetryAfter(error) }),
  };
}

function normalizeError(
  error: unknown,
  model: string,
  fallback: 'ENGINE_SUBMIT_FAILED' | 'ENGINE_RECOVERY_FAILED',
  requestId?: string,
): EngineError {
  const status = readStatus(error);
  const code = status === 401 || status === 403
    ? 'ENGINE_AUTHENTICATION_FAILED'
    : status === 429
      ? 'ENGINE_RATE_LIMITED'
      : status !== undefined && status >= 400 && status < 500
        ? 'ENGINE_REQUEST_REJECTED'
        : fallback;
  return new EngineError(code, error instanceof Error ? error.message : 'Replicate request failed.', {
    provider: 'replicate', model, requestId, httpStatus: status,
    retryable: status === 429 || (status !== undefined && status >= 500), cause: error,
  });
}

function readStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const value = 'status' in error ? error.status : undefined;
  return typeof value === 'number' ? value : undefined;
}

function readRetryAfter(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('response' in error)) {
    return undefined;
  }
  const response = error.response;
  if (!(response instanceof Response)) {
    return undefined;
  }
  const value = response.headers.get('retry-after');
  if (!value) {
    return undefined;
  }
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds * 1_000 : undefined;
}

function requireCredential(model: string, context: ProviderExecutionContext): void {
  if (!context.credential) {
    throw new EngineError('ENGINE_AUTHENTICATION_FAILED', 'Replicate credential is required.', {
      provider: 'replicate', model,
    });
  }
}

function toJsonValue(value: unknown): JsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(JSON.stringify(value)) as JsonValue;
  } catch {
    return undefined;
  }
}
