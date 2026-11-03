import { randomUUID } from 'node:crypto';
import type { JsonValue, ProviderExecutionContext } from '../../media/contracts.js';
import { EngineError, type EngineErrorCode } from '../../shared/errors.js';
import { isJsonObject } from '../../shared/json-object.js';
import { pollProviderJob } from '../../shared/polling.js';
import { createRequestTimeoutFetch } from '../../shared/request-timeout.js';
import { withProviderRetries } from '../../shared/retry.js';
import {
  comfyRouterHttpError,
  comfyRouterJobError,
  readComfyRouterBody,
  retryAfter,
  retryDecision,
  type ComfyRouterOperation,
} from './errors.js';
import type { ComfyRouterModelMetadata } from './metadata.js';
import type { ComfyRouterResult } from './outputs.js';

const DEFAULT_POLL_INTERVAL_MS = 3_000;
const MIN_POLL_INTERVAL_MS = 1_000;

interface ComfyRouterRequestStatus {
  status: 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED';
  errorType?: string;
  retryAfterMs?: number;
}

/**
 * Queues one run. Every attempt reuses one Idempotency-Key, so a retry after a
 * lost answer returns the original request instead of starting a second paid run.
 */
export async function submitComfyRouterRequest(input: {
  metadata: ComfyRouterModelMetadata;
  body: JsonValue;
  context: ProviderExecutionContext;
}): Promise<string> {
  const idempotencyKey = randomUUID();
  const serializedBody = JSON.stringify(input.body);
  const model = input.metadata.modelId;
  return withProviderRetries({
    provider: 'comfy-router',
    model,
    context: input.context,
    maxAttempts: 3,
    classify: retryDecision,
    operation: async () => {
      const response = await routerFetch({
        context: input.context,
        model,
        operation: 'submit',
        fallbackCode: 'ENGINE_SUBMIT_FAILED',
        url: `${input.metadata.modelUrl}/requests`,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: serializedBody,
        },
      });
      if (!response.ok) {
        throw await comfyRouterHttpError({ response, model, operation: 'submit', fallbackCode: 'ENGINE_SUBMIT_FAILED' });
      }
      const body = await readComfyRouterBody(response);
      const requestId = isJsonObject(body) ? body.request_id : undefined;
      if (typeof requestId !== 'string' || requestId.length === 0) {
        throw new EngineError('ENGINE_SUBMIT_FAILED', 'Comfy Router returned a malformed queued request.', {
          provider: 'comfy-router',
          model,
        });
      }
      return requestId;
    },
  });
}

/** Polls the status route at Router's Retry-After pace until the request finishes. */
export async function waitForComfyRouterRequest(input: {
  metadata: ComfyRouterModelMetadata;
  requestId: string;
  context: ProviderExecutionContext;
  recovery: boolean;
}): Promise<void> {
  const model = input.metadata.modelId;
  const operation: ComfyRouterOperation = input.recovery ? 'recover' : 'poll';
  const fallbackCode: EngineErrorCode = input.recovery ? 'ENGINE_RECOVERY_FAILED' : 'ENGINE_POLL_FAILED';
  const completed = await pollProviderJob({
    provider: 'comfy-router',
    model,
    requestId: input.requestId,
    context: input.context,
    intervalMs: DEFAULT_POLL_INTERVAL_MS,
    nextDelayMs: (status) => status.retryAfterMs === undefined
      ? undefined
      : Math.max(MIN_POLL_INTERVAL_MS, status.retryAfterMs),
    poll: async () => {
      const response = await routerFetch({
        context: input.context,
        model,
        requestId: input.requestId,
        operation,
        fallbackCode,
        url: `${requestUrl(input.metadata, input.requestId)}/status`,
      });
      if (!response.ok) {
        throw await comfyRouterHttpError({ response, model, operation, fallbackCode, requestId: input.requestId });
      }
      return parseStatus(await readComfyRouterBody(response), response, model, input.requestId, fallbackCode);
    },
    pollRetry: { maxAttempts: 3, classify: retryDecision },
    classify: (status) => status.status === 'COMPLETED' ? 'completed' : 'pending',
    failureMessage: () => 'Comfy Router request failed.',
  });
  if (completed.errorType) {
    throw comfyRouterJobError({ errorType: completed.errorType, model, requestId: input.requestId });
  }
}

/** Collects a finished request's native result, byte for byte what the model returned. */
export async function readComfyRouterResult(input: {
  metadata: ComfyRouterModelMetadata;
  requestId: string;
  context: ProviderExecutionContext;
  recovery: boolean;
}): Promise<ComfyRouterResult> {
  const model = input.metadata.modelId;
  const fallbackCode: EngineErrorCode = input.recovery ? 'ENGINE_RECOVERY_FAILED' : 'ENGINE_OUTPUT_INVALID';
  const response = await withProviderRetries({
    provider: 'comfy-router',
    model,
    context: input.context,
    maxAttempts: 3,
    classify: retryDecision,
    operation: async () => {
      const result = await routerFetch({
        context: input.context,
        model,
        requestId: input.requestId,
        operation: 'result',
        fallbackCode,
        url: requestUrl(input.metadata, input.requestId),
      });
      if (result.status === 202) {
        throw new EngineError('ENGINE_POLL_FAILED', 'Comfy Router result is not ready yet.', {
          provider: 'comfy-router',
          model,
          requestId: input.requestId,
          retryable: true,
          ...retryAfter(result),
        });
      }
      if (!result.ok) {
        throw await comfyRouterHttpError({ response: result, model, operation: 'result', fallbackCode, requestId: input.requestId });
      }
      return result;
    },
  });
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (contentType.includes('json')) {
    const body = await readComfyRouterBody(response);
    if (body === undefined) {
      throw new EngineError('ENGINE_OUTPUT_INVALID', 'Comfy Router returned an unreadable JSON result.', {
        provider: 'comfy-router',
        model,
        requestId: input.requestId,
      });
    }
    return { kind: 'json', body };
  }
  return {
    kind: 'bytes',
    bytes: new Uint8Array(await response.arrayBuffer()),
    mimeType: contentType || 'application/octet-stream',
  };
}

async function routerFetch(input: {
  context: ProviderExecutionContext;
  model: string;
  requestId?: string;
  operation: ComfyRouterOperation;
  fallbackCode: EngineErrorCode;
  url: string;
  init?: Parameters<typeof fetch>[1];
}): Promise<Response> {
  try {
    return await createRequestTimeoutFetch({
      provider: 'comfy-router',
      model: input.model,
      requestId: input.requestId,
      context: input.context,
    })(input.url, {
      ...input.init,
      headers: { ...input.init?.headers, 'X-API-Key': input.context.credential },
      redirect: 'error',
      signal: input.context.signal,
    });
  } catch (error) {
    if (error instanceof EngineError) {
      throw error;
    }
    throw new EngineError(
      input.context.signal.aborted ? 'ENGINE_CANCELLED' : input.fallbackCode,
      `Comfy Router ${input.operation} request could not be completed.`,
      {
        provider: 'comfy-router',
        model: input.model,
        requestId: input.requestId,
        retryable: !input.context.signal.aborted,
        cause: error,
      },
    );
  }
}

function parseStatus(
  body: JsonValue | undefined,
  response: Response,
  model: string,
  requestId: string,
  fallbackCode: EngineErrorCode,
): ComfyRouterRequestStatus {
  const status = isJsonObject(body) ? body.status : undefined;
  if (status !== 'IN_QUEUE' && status !== 'IN_PROGRESS' && status !== 'COMPLETED') {
    throw new EngineError(fallbackCode, 'Comfy Router returned a malformed request status.', {
      provider: 'comfy-router',
      model,
      requestId,
    });
  }
  const errorType = isJsonObject(body) && typeof body.error_type === 'string' ? body.error_type : undefined;
  return { status, ...(errorType ? { errorType } : {}), ...retryAfter(response) };
}

function requestUrl(metadata: ComfyRouterModelMetadata, requestId: string): string {
  if (requestId.length === 0) {
    throw new EngineError('ENGINE_RECOVERY_FAILED', 'Comfy Router recovery requires a non-empty request id.', {
      provider: 'comfy-router',
      model: metadata.modelId,
    });
  }
  return `${metadata.modelUrl}/requests/${encodeURIComponent(requestId)}`;
}
