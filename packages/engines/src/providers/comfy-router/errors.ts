import type { JsonValue } from '../../media/contracts.js';
import { EngineError, type EngineErrorCode } from '../../shared/errors.js';
import { isJsonObject, isJsonValue } from '../../shared/json-object.js';

export type ComfyRouterOperation = 'submit' | 'poll' | 'recover' | 'result' | 'estimate';

/** Router error buckets Renku acts on; any other bucket keeps the operation's fallback code. */
const ERROR_BUCKETS: Record<string, { code: EngineErrorCode; retryable: boolean }> = {
  invalid_input: { code: 'ENGINE_REQUEST_INVALID', retryable: false },
  content_policy_violation: { code: 'ENGINE_REQUEST_REJECTED', retryable: false },
  insufficient_credits: { code: 'ENGINE_REQUEST_REJECTED', retryable: false },
  not_enabled: { code: 'ENGINE_REQUEST_REJECTED', retryable: false },
  model_not_found: { code: 'ENGINE_REQUEST_INVALID', retryable: false },
  unauthorized: { code: 'ENGINE_AUTHENTICATION_FAILED', retryable: false },
  forbidden: { code: 'ENGINE_AUTHENTICATION_FAILED', retryable: false },
  provider_error: { code: 'ENGINE_JOB_FAILED', retryable: false },
  cancelled: { code: 'ENGINE_JOB_FAILED', retryable: false },
  provider_timeout: { code: 'ENGINE_OPERATION_TIMEOUT', retryable: false },
  queue_timeout: { code: 'ENGINE_OPERATION_TIMEOUT', retryable: false },
  deadline_exceeded: { code: 'ENGINE_OPERATION_TIMEOUT', retryable: true },
  rate_limited: { code: 'ENGINE_RATE_LIMITED', retryable: true },
  concurrency_limit_exceeded: { code: 'ENGINE_RATE_LIMITED', retryable: true },
  queue_backlog_full: { code: 'ENGINE_RATE_LIMITED', retryable: true },
  service_unavailable: { code: 'ENGINE_PROVIDER_UNAVAILABLE', retryable: true },
  request_not_found: { code: 'ENGINE_RECOVERY_FAILED', retryable: false },
  result_expired: { code: 'ENGINE_RECOVERY_FAILED', retryable: false },
};

export async function readComfyRouterBody(response: Response): Promise<JsonValue | undefined> {
  try {
    const value = JSON.parse(await response.text()) as unknown;
    return isJsonValue(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** An HTTP failure, classified by its Router error bucket and status. */
export async function comfyRouterHttpError(input: {
  response: Response;
  model: string;
  operation: ComfyRouterOperation;
  fallbackCode: EngineErrorCode;
  requestId?: string;
}): Promise<EngineError> {
  const status = input.response.status;
  const body = await readComfyRouterBody(input.response);
  const errorType = input.response.headers.get('x-comfy-error-type')
    ?? (isJsonObject(body) && typeof body.error_type === 'string' ? body.error_type : undefined);
  // An invalid_input on 409 is an idempotency-key conflict, not a field problem.
  const bucket = errorType === 'invalid_input' && status === 409
    ? { code: 'ENGINE_REQUEST_REJECTED' as const, retryable: false }
    : errorType ? ERROR_BUCKETS[errorType] : undefined;
  const code = bucket?.code ?? statusCode(status, input.fallbackCode);
  const detail = readDetail(body);
  return new EngineError(
    code,
    `Comfy Router ${input.operation} request failed with HTTP ${status}${detail.message ? `: ${detail.message}` : '.'}`,
    {
      provider: 'comfy-router',
      model: input.model,
      requestId: input.requestId,
      httpStatus: status,
      retryable: bucket?.retryable ?? (status === 429 || status >= 500),
      ...retryAfter(input.response),
      details: {
        ...(errorType ? { errorType } : {}),
        ...routerRequestId(input.response),
        ...(detail.fields.length > 0 ? { fields: detail.fields } : {}),
      },
    },
  );
}

/** A queued request that finished without a result carries its bucket on the status read. */
export function comfyRouterJobError(input: {
  errorType: string;
  model: string;
  requestId: string;
}): EngineError {
  const bucket = ERROR_BUCKETS[input.errorType];
  return new EngineError(
    bucket?.code ?? 'ENGINE_JOB_FAILED',
    `Comfy Router request ${input.requestId} finished without a result (${input.errorType}).`,
    {
      provider: 'comfy-router',
      model: input.model,
      requestId: input.requestId,
      details: { errorType: input.errorType },
    },
  );
}

export function retryAfter(response: Response): { retryAfterMs?: number } {
  const value = response.headers.get('retry-after');
  if (!value) {
    return {};
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return { retryAfterMs: Math.min(Math.max(0, seconds * 1_000), 60_000) };
  }
  const date = Date.parse(value);
  return Number.isFinite(date)
    ? { retryAfterMs: Math.min(Math.max(0, date - Date.now()), 60_000) }
    : {};
}

export function retryDecision(error: unknown): { retryable: boolean; retryAfterMs?: number } {
  return error instanceof EngineError
    ? { retryable: error.retryable, retryAfterMs: error.retryAfterMs }
    : { retryable: false };
}

function statusCode(status: number, fallback: EngineErrorCode): EngineErrorCode {
  if (status === 401 || status === 403) {
    return 'ENGINE_AUTHENTICATION_FAILED';
  }
  if (status === 400 || status === 413 || status === 422) {
    return 'ENGINE_REQUEST_INVALID';
  }
  if (status === 429) {
    return 'ENGINE_RATE_LIMITED';
  }
  if (status === 503) {
    return 'ENGINE_PROVIDER_UNAVAILABLE';
  }
  return fallback;
}

/**
 * Router's `detail` is safe to show; a validation list keeps only each
 * field's path and reason, never the echoed input, which can hold inline media.
 */
function readDetail(body: JsonValue | undefined): {
  message?: string;
  fields: Array<{ loc: JsonValue; msg: string }>;
} {
  if (!isJsonObject(body)) {
    return { fields: [] };
  }
  if (typeof body.detail === 'string') {
    const upstream = typeof body.upstream_detail === 'string' ? ` (${body.upstream_detail})` : '';
    return { message: `${body.detail}${upstream}`, fields: [] };
  }
  if (!Array.isArray(body.detail)) {
    return { fields: [] };
  }
  const fields = body.detail.flatMap((entry) => (
    isJsonObject(entry) && typeof entry.msg === 'string'
      ? [{ loc: Array.isArray(entry.loc) ? entry.loc : [], msg: entry.msg }]
      : []
  ));
  const message = fields
    .map((field) => `${Array.isArray(field.loc) ? field.loc.join('.') : ''}: ${field.msg}`)
    .join('; ');
  return { ...(message ? { message } : {}), fields };
}

function routerRequestId(response: Response): { routerRequestId?: string } {
  const value = response.headers.get('x-comfy-request-id');
  return value ? { routerRequestId: value } : {};
}
