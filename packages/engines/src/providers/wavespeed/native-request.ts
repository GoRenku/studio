import type { JsonValue, ProviderRequest } from '../../media/contracts.js';

/** What a WaveSpeed task is submitted with: the route, whose path the request is posted to, and its JSON body. */
export interface WaveSpeedNativeRequest {
  [key: string]: JsonValue;
  model: string;
  input: JsonValue;
}

/** The request `execute` submits to WaveSpeed, and another app sends through WaveSpeed's own tools. */
export function buildWaveSpeedNativeRequest(request: ProviderRequest): WaveSpeedNativeRequest {
  return { model: request.model, input: request.input };
}
