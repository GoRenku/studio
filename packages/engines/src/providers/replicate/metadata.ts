import type { JsonValue, ProviderCatalogContext } from '../../media/contracts.js';
import { requireCatalogKey } from '../../shared/catalog-key.js';
import { retrieveProviderMetadata } from '../../shared/metadata-retrieval.js';
import { EngineError } from '../../shared/errors.js';
import { isJsonObject } from '../../shared/json-object.js';

/** Replicate serves model metadata only to key holders. */
export async function loadReplicateInputSchema(
  model: string,
  context: ProviderCatalogContext,
): Promise<JsonValue> {
  const parsed = parseReplicateModel(model);
  const apiKey = requireCatalogKey({ provider: 'replicate', label: 'Replicate', model, record: 'schema', context });
  const url = parsed.version
    ? `https://api.replicate.com/v1/models/${parsed.owner}/${parsed.name}/versions/${parsed.version}`
    : `https://api.replicate.com/v1/models/${parsed.owner}/${parsed.name}`;
  const metadata = await retrieveProviderMetadata({
    key: { provider: 'replicate', model, url, contractVersion: parsed.version },
    context,
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const version = parsed.version
    ? metadata.body
    : isJsonObject(metadata.body) ? metadata.body.latest_version : undefined;
  const schema = readPath(version, ['openapi_schema', 'components', 'schemas', 'Input']);
  const components = readPath(version, ['openapi_schema', 'components']);
  if (!isJsonObject(schema) || !isJsonObject(components)) {
    throw new EngineError(
      'ENGINE_METADATA_INVALID',
      `Replicate metadata for ${model} does not contain an input schema.`,
      { provider: 'replicate', model },
    );
  }
  return { ...schema, components };
}

export function parseReplicateModel(model: string): {
  owner: string;
  name: string;
  version?: string;
} {
  const [identifier, version] = model.split(':', 2);
  const [owner, name, ...extra] = identifier.split('/');
  if (!owner || !name || extra.length > 0) {
    throw new EngineError(
      'ENGINE_REQUEST_INVALID',
      'Replicate model must use owner/model or owner/model:version.',
      { provider: 'replicate', model },
    );
  }
  return { owner, name, ...(version ? { version } : {}) };
}

function readPath(value: JsonValue | undefined, path: string[]): JsonValue | undefined {
  let current = value;
  for (const segment of path) {
    if (!isJsonObject(current)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}
