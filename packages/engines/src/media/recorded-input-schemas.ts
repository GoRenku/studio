import type { JsonValue, ProviderCatalogContext, ProviderMetadataCacheKey } from './contracts.js';
import { EngineError } from '../shared/errors.js';
import { assertValidJsonSchema } from '../shared/json-schema-validation.js';
import { isJsonObject, isJsonValue } from '../shared/json-object.js';

/** Recorded schemas share the provider metadata cache under their own key space, beside recorded prices. */
const RECORDED_SCHEMA_CONTRACT = 'recorded-schema-1';

function recordedSchemaKey(provider: string, model: string): ProviderMetadataCacheKey {
  return { provider, model, url: `renku-recorded-schema:${provider}/${model}`, contractVersion: RECORDED_SCHEMA_CONTRACT };
}

/**
 * Stores a route's input schema that the agent read through the provider's
 * own tools, such as its MCP server's schema tool. It must be a JSON Schema
 * object. It never expires; recording again replaces it.
 */
export async function recordInputSchema(input: {
  provider: string;
  model: string;
  schema: unknown;
  context: ProviderCatalogContext;
}): Promise<JsonValue> {
  if (!isJsonValue(input.schema) || !isJsonObject(input.schema)) {
    throw new EngineError(
      'ENGINE_METADATA_INVALID',
      `A recorded input schema for ${input.provider}/${input.model} must be a JSON Schema object.`,
      { provider: input.provider, model: input.model },
    );
  }
  assertValidJsonSchema({ provider: input.provider, model: input.model, schema: input.schema });
  await input.context.metadataCache.write(recordedSchemaKey(input.provider, input.model), {
    body: input.schema,
    contentType: 'application/json',
    fetchedAt: (input.context.clock ?? (() => new Date()))().toISOString(),
  });
  return input.schema;
}

/** The recorded input schema of one route, or null when none is recorded. */
export async function readRecordedInputSchema(input: {
  provider: string;
  model: string;
  context: ProviderCatalogContext;
}): Promise<JsonValue | null> {
  const entry = await input.context.metadataCache.read(recordedSchemaKey(input.provider, input.model));
  if (!entry) {
    return null;
  }
  if (!isJsonObject(entry.body)) {
    throw new EngineError(
      'ENGINE_METADATA_INVALID',
      `The recorded input schema for ${input.provider}/${input.model} is not a JSON Schema object.`,
      { provider: input.provider, model: input.model },
    );
  }
  return entry.body;
}

/**
 * The input schema of one route, wherever Engines reads one: schema show,
 * validation, generation and estimate defaults.
 *
 * A recorded schema, when present, is the schema. This is deliberate: the
 * agent records a schema when it reached the provider through the provider's
 * own tools, often without a key, and Renku must check requests against that
 * same schema. The provider's catalog is not consulted and the two are never
 * merged; recording again is the only way to change it. Without a recorded
 * schema, the provider's catalog is read, with the key where the provider
 * requires one, and a missing key fails clearly.
 */
export async function readRouteInputSchema<Catalog extends JsonValue | undefined>(input: {
  provider: string;
  model: string;
  context: ProviderCatalogContext;
  readCatalogSchema: () => Promise<Catalog>;
}): Promise<JsonValue | Catalog> {
  const recorded = await readRecordedInputSchema(input);
  return recorded === null ? input.readCatalogSchema() : recorded;
}
