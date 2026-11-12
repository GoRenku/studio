import type { JsonValue, ProviderRequest } from '../../media/contracts.js';
import { EngineError } from '../../shared/errors.js';

/** What fal.ai's queue receives for one request: the route's endpoint and its input. */
export interface FalNativeRequest {
  [key: string]: JsonValue;
  endpointId: string;
  input: Record<string, JsonValue>;
}

/** The request `execute` submits to fal.ai's queue, and another app sends through fal.ai's own tools. */
export function buildFalNativeRequest(request: ProviderRequest): FalNativeRequest {
  return { endpointId: request.model, input: asObject(request.input, request.model) };
}

function asObject(value: JsonValue, model: string): Record<string, JsonValue> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new EngineError('ENGINE_REQUEST_INVALID', 'Fal.ai input must be an object.', {
      provider: 'fal-ai', model,
    });
  }
  return value;
}
