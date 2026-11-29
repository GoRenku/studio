import type {
  JsonValue,
  MediaProvider,
  ProviderExecutionContext,
  ProviderExecutionResult,
  ProviderRequest,
} from '../../media/contracts.js';
import { replaceLocalMediaFilesWithValidationUrls } from '../../media/local-files.js';
import { readRouteInputSchema } from '../../media/recorded-input-schemas.js';
import { EngineError } from '../../shared/errors.js';
import { validateJsonSchema } from '../../shared/json-schema-validation.js';
import { pikaJobFailure, PikaTerminalJobError } from './errors.js';
import { resolvePikaJob, submitPikaJob } from './jobs.js';
import {
  loadPikaOperationMetadata,
  type PikaOperationMetadata,
} from './metadata.js';
import { preflightPikaLocalMedia, uploadPikaLocalMedia } from './uploads.js';
import { quotePikaCost, readPikaPrice } from './pricing.js';
import type { ProviderDescriptor } from '../../provider-catalog/contracts.js';

export const PIKA_PROVIDER: ProviderDescriptor = {
  id: 'pika',
  label: 'Pika',
  environmentVariable: 'PIKA_API_KEY',
  mediaKinds: ['image', 'video', 'audio'],
  temporaryMediaHosts: [],
};

export function createPikaMediaProvider(): MediaProvider {
  return {
    id: PIKA_PROVIDER.id,
    label: PIKA_PROVIDER.label,
    cloudGeneration: 'unavailable',
    readPrice: readPikaPrice,
    quoteCost: quotePikaCost,
    async readInputSchema(model, context) {
      return (await loadPikaOperationMetadata(model, context)).inputSchema;
    },
    async validate(request, context) {
      const schema = await readRouteInputSchema({
        provider: 'pika',
        model: request.model,
        context,
        readCatalogSchema: async () => (await loadPikaOperationMetadata(request.model, context)).inputSchema,
      });
      await validatePikaRequest(request, schema);
    },
    async execute(request, context) {
      requireCredential(request.model, context);
      const metadata = await loadPikaOperationMetadata(request.model, context);
      const schema = await readRouteInputSchema({
        provider: 'pika',
        model: request.model,
        context,
        readCatalogSchema: async () => metadata.inputSchema,
      });
      const preflight = await validatePikaRequest(request, schema);
      const uploadedInput = await uploadPikaLocalMedia({
        request,
        context,
        preflight,
      });
      validateJsonSchema({
        provider: 'pika',
        model: request.model,
        schema,
        value: uploadedInput,
      });
      return executePikaRequest(metadata, uploadedInput, context);
    },
    async recover(request, context) {
      requireCredential(request.model, context);
      const metadata = await loadPikaOperationMetadata(request.model, context);
      const result = await resolvePikaJob({
        metadata,
        requestId: request.requestId,
        context,
        recovery: true,
      });
      return executionResult(metadata, result);
    },
  };
}

/** Checks the request and its local media against the route's schema. */
async function validatePikaRequest(
  request: ProviderRequest,
  schema: JsonValue,
) {
  const preflight = await preflightPikaLocalMedia({
    request,
    schema,
  });
  validateJsonSchema({
    provider: 'pika',
    model: request.model,
    schema,
    value: replaceLocalMediaFilesWithValidationUrls(request.input),
  });
  return preflight;
}

async function executePikaRequest(
  metadata: PikaOperationMetadata,
  body: JsonValue,
  context: ProviderExecutionContext,
): Promise<ProviderExecutionResult> {
  const startedAt = now(context);
  let terminalRetryUsed = false;
  for (;;) {
    const submitted = await submitPikaJob({
      metadata,
      body,
      context: contextWithinDeadline(context, startedAt, metadata.apiId),
    });
    try {
      if (submitted.job.status === 'failed') {
        throw pikaJobFailure(submitted.job, metadata.apiId, submitted.retryAfterMs);
      }
      const result = await resolvePikaJob({
        metadata,
        requestId: submitted.job.id,
        context: contextWithinDeadline(
          context,
          startedAt,
          metadata.apiId,
          submitted.job.id,
        ),
        initialJob: submitted.job,
        recovery: false,
      });
      return executionResult(metadata, result);
    } catch (error) {
      if (!terminalRetryUsed && isRetryableTerminalJobError(error)) {
        terminalRetryUsed = true;
        await waitForTerminalRetry(error, context, startedAt);
        continue;
      }
      throw error;
    }
  }
}

function executionResult(
  metadata: PikaOperationMetadata,
  result: Awaited<ReturnType<typeof resolvePikaJob>>,
): ProviderExecutionResult {
  return {
    provider: 'pika',
    model: metadata.apiId,
    requestId: result.requestId,
    artifacts: result.artifacts,
    receipt: result.receipt,
  };
}

function isRetryableTerminalJobError(error: unknown): error is PikaTerminalJobError {
  return error instanceof PikaTerminalJobError
    && (error.code === 'ENGINE_RATE_LIMITED' || error.code === 'ENGINE_PROVIDER_UNAVAILABLE');
}

async function waitForTerminalRetry(
  error: PikaTerminalJobError,
  context: ProviderExecutionContext,
  startedAt: number,
): Promise<void> {
  const remaining = remainingTime(context, startedAt);
  const delay = error.retryAfterMs ?? 1_000;
  if (remaining <= 0 || delay >= remaining) {
    throw operationTimeout(error.model, error.requestId, error);
  }
  await (context.sleep ?? sleep)(delay, context.signal);
}

function contextWithinDeadline(
  context: ProviderExecutionContext,
  startedAt: number,
  model: string,
  requestId?: string,
): ProviderExecutionContext {
  const remaining = remainingTime(context, startedAt);
  if (remaining <= 0) {
    throw operationTimeout(model, requestId);
  }
  return {
    ...context,
    operationTimeoutMs: remaining,
    requestTimeoutMs: Math.min(context.requestTimeoutMs, remaining),
  };
}

function remainingTime(context: ProviderExecutionContext, startedAt: number): number {
  return context.operationTimeoutMs - (now(context) - startedAt);
}

function now(context: ProviderExecutionContext): number {
  return (context.clock ?? (() => new Date()))().getTime();
}

function operationTimeout(
  model: string | undefined,
  requestId?: string,
  cause?: unknown,
): EngineError {
  return new EngineError(
    'ENGINE_OPERATION_TIMEOUT',
    'Pika media generation exceeded its operation deadline.',
    { provider: 'pika', model, requestId, retryable: true, cause },
  );
}

function sleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal.reason);
    };
    const timeout = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function requireCredential(model: string, context: ProviderExecutionContext): void {
  if (!context.credential) {
    throw new EngineError(
      'ENGINE_AUTHENTICATION_FAILED',
      'Pika credential is required.',
      { provider: 'pika', model },
    );
  }
}
