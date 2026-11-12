import type { JsonValue, MediaProvider, ProviderRequest } from './contracts.js';
import { isEngineError } from '../shared/errors.js';
import { isJsonObject } from '../shared/json-object.js';

/**
 * A review document may write its prompt once, at the top level. When the
 * request leaves out the route's prompt field, the prompt goes there. When the
 * request sets the field itself, it is sent as written: the top-level prompt
 * may deliberately differ (for example a readable prompt beside a transformed
 * native one), and prompt text is opaque to Renku. The answer never carries
 * the top-level prompt, so providers see only their own request.
 */
export async function applyReviewPrompt(input: {
  provider: MediaProvider;
  request: ProviderRequest;
  readInputSchema: () => Promise<JsonValue>;
}): Promise<ProviderRequest> {
  const { model, input: request, prompt } = input.request;
  if (typeof prompt !== 'string' || !isJsonObject(request)) {
    return { model, input: request };
  }
  const field = input.provider.promptField?.(model) ?? null;
  if (field === null) {
    return { model, input: request };
  }
  if (Object.hasOwn(request, field)) {
    return { model, input: request };
  }
  if (!await routeDeclaresField(input.readInputSchema, field)) {
    return { model, input: request };
  }
  return { model, input: { ...request, [field]: prompt } };
}

/**
 * Whether the route's input schema has the prompt field. A provider that
 * serves no schema for a route names that route's prompt field itself.
 */
async function routeDeclaresField(readInputSchema: () => Promise<JsonValue>, field: string): Promise<boolean> {
  let schema: JsonValue;
  try {
    schema = await readInputSchema();
  } catch (error) {
    if (isEngineError(error) && error.code === 'ENGINE_INPUT_SCHEMA_UNAVAILABLE') {
      return true;
    }
    throw error;
  }
  const properties = isJsonObject(schema) ? schema.properties : undefined;
  return !isJsonObject(properties) || Object.hasOwn(properties, field);
}
