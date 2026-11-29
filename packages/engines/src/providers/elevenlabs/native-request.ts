import type { JsonValue, NativeProviderRequest, ProviderRequest } from '../../media/contracts.js';
import { EngineError } from '../../shared/errors.js';
import { resolveElevenLabsOperation } from './operations/registry.js';

/**
 * The request an ElevenLabs operation sends through the SDK, in the SDK's
 * field names: what `execute` sends, and what another app sends through
 * ElevenLabs' own tools. Fields the request leaves unset are left out.
 */
export function buildElevenLabsNativeRequest(request: ProviderRequest): NativeProviderRequest {
  const { operation, target } = resolveElevenLabsOperation(request.model);
  return JSON.parse(JSON.stringify(operation.nativeRequest(elevenLabsInput(request), target))) as NativeProviderRequest;
}

/** An ElevenLabs request's input, which is always one object. */
export function elevenLabsInput(request: ProviderRequest): Record<string, JsonValue> {
  const value = request.input;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new EngineError('ENGINE_REQUEST_INVALID', 'ElevenLabs input must be an object.', {
      provider: 'elevenlabs', model: request.model,
    });
  }
  return value;
}
