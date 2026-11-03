import type { JsonValue, LocalMediaFile } from '../../media/contracts.js';
import {
  findLocalMediaFiles,
  isLocalMediaFile,
  readLocalMediaFile,
} from '../../media/local-files.js';
import { EngineError } from '../../shared/errors.js';
import { isJsonObject } from '../../shared/json-object.js';
import { sniffMediaType, toDataUri } from './media-types.js';

/** Combinator nesting deeper than this is not followed while locating a field's schema. */
const MAX_SCHEMA_DEPTH = 32;

/** Valid base64 that stands in for a file during validation. */
const VALIDATION_BASE64 = 'AAAA';

type PlaceLocalMedia = (marker: LocalMediaFile, base64Field: boolean) => JsonValue | Promise<JsonValue>;

/**
 * Router has no general upload route, so each local file is sent inline. A
 * field whose schema declares base64 content (`format: byte` or
 * `contentEncoding: base64`) gets the bare base64 bytes; any other field gets a
 * data URI, the inline form Router documents for media URLs.
 */
export function embedLocalMedia(input: {
  value: JsonValue;
  schema: JsonValue;
  model: string;
}): Promise<JsonValue> {
  return placeLocalMedia(input.value, input.schema, async (marker, base64Field) => {
    const file = await readLocalMediaFile(marker, 'comfy-router', input.model);
    const mimeType = file.mimeType ?? sniffMediaType(file.bytes);
    if (!mimeType) {
      throw new EngineError(
        'ENGINE_LOCAL_MEDIA_INVALID',
        `Local media file "${file.$file}" needs a mimeType; its type could not be recognized.`,
        { provider: 'comfy-router', model: input.model },
      );
    }
    return base64Field ? Buffer.from(file.bytes).toString('base64') : toDataUri(file.bytes, mimeType);
  });
}

/** Stands in for each file with a value of the shape it will be sent in, so validation can run before reading files. */
export function replaceLocalMediaWithValidationValues(input: {
  value: JsonValue;
  schema: JsonValue;
}): Promise<JsonValue> {
  return placeLocalMedia(input.value, input.schema, (marker, base64Field) => (
    base64Field ? VALIDATION_BASE64 : `https://local-media.invalid/${encodeURIComponent(marker.$file)}`
  ));
}

function placeLocalMedia(value: JsonValue, schema: JsonValue, place: PlaceLocalMedia): Promise<JsonValue> {
  findLocalMediaFiles(value);
  return walk(value, expand([schema], schema), { root: schema, place });
}

async function walk(
  value: JsonValue,
  schemas: Record<string, JsonValue>[],
  input: { root: JsonValue; place: PlaceLocalMedia },
): Promise<JsonValue> {
  if (isLocalMediaFile(value)) {
    return input.place(value, schemas.some(isBase64Field));
  }
  if (Array.isArray(value)) {
    const itemSchemas = expand(schemas.flatMap((schema) => isJsonObject(schema.items) ? [schema.items] : []), input.root);
    return Promise.all(value.map((entry) => walk(entry, itemSchemas, input)));
  }
  if (isJsonObject(value)) {
    const entries = await Promise.all(Object.entries(value).map(async ([key, entry]) => [
      key,
      await walk(entry, expand(schemas.flatMap((schema) => propertySchema(schema, key)), input.root), input),
    ] as const));
    return Object.fromEntries(entries);
  }
  return value;
}

/** Every schema a value at this location may match: references resolved, combinators flattened. */
function expand(schemas: JsonValue[], root: JsonValue, depth = 0): Record<string, JsonValue>[] {
  if (depth > MAX_SCHEMA_DEPTH) {
    return [];
  }
  return schemas.flatMap((candidate) => {
    const schema = resolveReference(candidate, root);
    if (!isJsonObject(schema)) {
      return [];
    }
    const branches = ['allOf', 'anyOf', 'oneOf'].flatMap((keyword) => {
      const listed = schema[keyword];
      return Array.isArray(listed) ? listed : [];
    });
    return [schema, ...expand(branches, root, depth + 1)];
  });
}

function propertySchema(schema: Record<string, JsonValue>, key: string): JsonValue[] {
  const declared = isJsonObject(schema.properties) ? schema.properties[key] : undefined;
  if (declared !== undefined) {
    return [declared];
  }
  return isJsonObject(schema.additionalProperties) ? [schema.additionalProperties] : [];
}

function resolveReference(schema: JsonValue, root: JsonValue): JsonValue | undefined {
  let current: JsonValue | undefined = schema;
  for (let hops = 0; isJsonObject(current) && typeof current.$ref === 'string'; hops += 1) {
    if (hops > MAX_SCHEMA_DEPTH || !current.$ref.startsWith('#/')) {
      return undefined;
    }
    current = current.$ref.slice(2).split('/').reduce<JsonValue | undefined>(
      (node, segment) => isJsonObject(node) ? node[segment.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined,
      root,
    );
  }
  return current;
}

function isBase64Field(schema: Record<string, JsonValue>): boolean {
  return schema.format === 'byte' || schema.contentEncoding === 'base64';
}
