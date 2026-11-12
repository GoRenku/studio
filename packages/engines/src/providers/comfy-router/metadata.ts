import type { JsonValue, ProviderCatalogContext } from '../../media/contracts.js';
import { requireCatalogKey, type CatalogRecord } from '../../shared/catalog-key.js';
import { assertValidJsonSchema } from '../../shared/json-schema-validation.js';
import { PROVIDER_CATALOG_MAX_AGE_MS, retrieveProviderMetadata } from '../../shared/metadata-retrieval.js';
import { EngineError } from '../../shared/errors.js';
import { isJsonObject } from '../../shared/json-object.js';

export const COMFY_ROUTER_ORIGIN = 'https://api.comfy.org';

export type ComfyRouterOutputKind = 'image' | 'video' | 'audio';

/** A video model also lists audio for its soundtrack, so the first kind present here names the output. */
const OUTPUT_KIND_PRIORITY: readonly ComfyRouterOutputKind[] = ['video', 'image', 'audio'];

export interface ComfyRouterModelMetadata {
  modelId: string;
  /** The model's own route; queue routes live beneath it. */
  modelUrl: string;
  inputSchema: JsonValue;
  outputKind: ComfyRouterOutputKind;
}

/** Comfy Router serves model documents and estimates only to key holders. */
export function comfyRouterCatalogKey(model: string, record: CatalogRecord, context: ProviderCatalogContext): string {
  return requireCatalogKey({ provider: 'comfy-router', label: 'Comfy Router', model, record, context });
}

/**
 * Reads one model's OpenAPI document with the provider key. Its POST request
 * body is the input schema, and its declared output modalities say which
 * media the result holds.
 */
export async function loadComfyRouterModelMetadata(
  model: string,
  context: ProviderCatalogContext,
  apiKey: string,
): Promise<ComfyRouterModelMetadata> {
  const modelUrl = comfyRouterModelUrl(model);
  const metadata = await retrieveProviderMetadata({
    key: { provider: 'comfy-router', model, url: `${modelUrl}/openapi.json` },
    context,
    headers: { 'X-API-Key': apiKey },
    defaultMaxAgeMs: PROVIDER_CATALOG_MAX_AGE_MS,
  });
  const document = metadata.body;
  if (!isJsonObject(document) || !isJsonObject(document.paths)) {
    throw invalidMetadata(model);
  }
  const operation = document.paths[`/v2/models/${model}`];
  const schema = isJsonObject(operation) && isJsonObject(operation.post)
    ? readPath(operation.post, ['requestBody', 'content', 'application/json', 'schema'])
    : undefined;
  if (!isJsonObject(schema)) {
    throw invalidMetadata(model);
  }
  const inputSchema: JsonValue = isJsonObject(document.components)
    ? { ...schema, components: document.components }
    : schema;
  assertValidJsonSchema({ provider: 'comfy-router', model, schema: inputSchema });
  return {
    modelId: model,
    modelUrl,
    inputSchema,
    outputKind: readOutputKind(model, document['x-comfy-router-output-modalities']),
  };
}

export function comfyRouterModelUrl(model: string): string {
  if (!isExactComfyRouterModelId(model)) {
    throw new EngineError(
      'ENGINE_REQUEST_INVALID',
      'Comfy Router model must be the exact "{provider}/{model}" catalog id.',
      { provider: 'comfy-router', model },
    );
  }
  return `${COMFY_ROUTER_ORIGIN}/v2/models/${model}`;
}

function isExactComfyRouterModelId(model: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(model)
    && model.split('/').every((segment) => segment !== '.' && segment !== '..');
}

function readOutputKind(model: string, value: JsonValue | undefined): ComfyRouterOutputKind {
  const modalities = Array.isArray(value) ? value : [];
  const kind = OUTPUT_KIND_PRIORITY.find((candidate) => modalities.includes(candidate));
  if (!kind) {
    throw new EngineError(
      'ENGINE_METADATA_INVALID',
      `Comfy Router model "${model}" does not declare an image, video, or audio output.`,
      { provider: 'comfy-router', model },
    );
  }
  return kind;
}

function invalidMetadata(model: string): EngineError {
  return new EngineError(
    'ENGINE_METADATA_INVALID',
    `Comfy Router metadata for "${model}" does not contain a JSON input schema.`,
    { provider: 'comfy-router', model },
  );
}

function readPath(value: Record<string, JsonValue>, path: string[]): JsonValue | undefined {
  let current: JsonValue = value;
  for (const segment of path) {
    if (!isJsonObject(current)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}
