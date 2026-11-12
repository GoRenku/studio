import type { JsonValue, ProviderRequest } from '../../media/contracts.js';
import { EngineError } from '../../shared/errors.js';
import { parseReplicateModel } from './metadata.js';

/** What a Replicate prediction is created with: the pinned version or the model, and its input. */
export type ReplicateNativeRequest = {
  [key: string]: JsonValue;
  input: Record<string, JsonValue>;
} & ({ version: string } | { model: string });

/** The request `execute` creates a prediction with, and another app sends through Replicate's own tools. */
export function buildReplicateNativeRequest(request: ProviderRequest): ReplicateNativeRequest {
  const parsed = parseReplicateModel(request.model);
  return {
    ...(parsed.version ? { version: parsed.version } : { model: `${parsed.owner}/${parsed.name}` }),
    input: asObject(request.input, request.model),
  };
}

function asObject(value: JsonValue, model: string): Record<string, JsonValue> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new EngineError('ENGINE_REQUEST_INVALID', 'Replicate input must be an object.', {
      provider: 'replicate', model,
    });
  }
  return value;
}
