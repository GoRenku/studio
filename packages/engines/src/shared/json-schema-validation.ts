import { channel } from 'node:diagnostics_channel';
import { Validator, type OutputUnit, type Schema, type SchemaDraft } from '@cfworker/json-schema';
import type { JsonValue } from '../media/contracts.js';
import { EngineError } from './errors.js';
import { isJsonObject } from './json-object.js';
import { JSON_SCHEMA_STRUCTURE } from './json-schema-structure.js';

/**
 * Provider schemas arrive as data (from Skill route descriptions and recorded
 * provider metadata), so they are interpreted, never compiled to code: the same
 * validator runs on a computer and inside a Cloudflare Worker, which forbids
 * code generation.
 */
const draft2020Keywords = new Set([
  '$defs',
  '$dynamicAnchor',
  '$dynamicRef',
  'dependentRequired',
  'dependentSchemas',
  'maxContains',
  'minContains',
  'prefixItems',
  'unevaluatedItems',
  'unevaluatedProperties',
]);
/** Keywords whose failure only reports that a subschema failed; the subschema's own errors say why. */
const subschemaKeywords = new Set([
  '$ref',
  '$dynamicRef',
  '$recursiveRef',
  'additionalItems',
  'allOf',
  'dependentSchemas',
  'else',
  'if',
  'items',
  'patternProperties',
  'prefixItems',
  'properties',
  'propertyNames',
  'then',
  'unevaluatedItems',
]);
const structureValidator = new Validator(JSON_SCHEMA_STRUCTURE, '2020-12', false);
const validators = new WeakMap<object, Validator>();

const performanceChannel = channel('renku.performance');

export function validateJsonSchema(input: {
  provider: string;
  model: string;
  schema: JsonValue;
  value: JsonValue;
}): void {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'success';
  try {
    const validator = compileJsonSchema(input);
    const result = runValidator(input, validator);
    if (result.valid) {
      return;
    }
    throw new EngineError(
      'ENGINE_REQUEST_INVALID',
      `Request for ${input.provider}/${input.model} does not satisfy the provider schema.`,
      {
        provider: input.provider,
        model: input.model,
        details: requestErrorDetails(input.schema, result.errors),
      },
    );
  } catch (error) {
    outcome = 'failure';
    throw error;
  } finally {
    if (started !== undefined) {
      performanceChannel.publish({ package: 'engines', phase: 'validation', durationMs: performance.now() - started, outcome });
    }
  }
}

export function assertValidJsonSchema(input: {
  provider: string;
  model: string;
  schema: JsonValue;
}): void {
  compileJsonSchema(input);
}

function compileJsonSchema(input: {
  provider: string;
  model: string;
  schema: JsonValue;
}): Validator {
  try {
    const cacheKey = isJsonObject(input.schema) ? input.schema : null;
    const cached = cacheKey ? validators.get(cacheKey) : undefined;
    if (cached) {
      return cached;
    }
    const validator = createValidator(input.schema);
    if (cacheKey) {
      validators.set(cacheKey, validator);
    }
    return validator;
  } catch (error) {
    throw metadataInvalid(input, error);
  }
}

function runValidator(input: { provider: string; model: string; value: JsonValue }, validator: Validator) {
  try {
    return validator.validate(input.value);
  } catch (error) {
    // An unresolvable $ref surfaces only when validation reaches it.
    throw metadataInvalid(input, error);
  }
}

function metadataInvalid(input: { provider: string; model: string }, cause: unknown): EngineError {
  return new EngineError(
    'ENGINE_METADATA_INVALID',
    `Provider schema for ${input.provider}/${input.model} is invalid.`,
    { provider: input.provider, model: input.model, cause },
  );
}

function createValidator(schema: JsonValue): Validator {
  if (typeof schema !== 'boolean' && !isJsonObject(schema)) {
    throw new Error('A JSON Schema is an object or a boolean.');
  }
  const structure = structureValidator.validate(schema);
  if (!structure.valid) {
    const first = structure.errors.find((unit) => !subschemaKeywords.has(unit.keyword) && unit.keyword !== 'anyOf') ?? structure.errors[0];
    throw new Error(`Not a JSON Schema at ${instancePath(first?.instanceLocation ?? '#') || '/'}: ${first?.error ?? 'invalid'}`);
  }
  assertPatternsCompile(schema);
  return new Validator(schema as Schema | boolean, schemaDraft(schema), false);
}

function schemaDraft(schema: JsonValue): SchemaDraft {
  const declaredDialect = isJsonObject(schema) ? schema.$schema : undefined;
  if (declaredDialect !== undefined && typeof declaredDialect !== 'string') {
    throw new Error('JSON Schema $schema must be a string.');
  }
  if (declaredDialect !== undefined) {
    if (isDraft2020Dialect(declaredDialect)) {
      return '2020-12';
    }
    if (isDraft7Dialect(declaredDialect)) {
      return '7';
    }
    throw new Error(`Unsupported JSON Schema dialect: ${declaredDialect}`);
  }
  return containsDraft2020Keyword(schema) ? '2020-12' : '7';
}

function isDraft2020Dialect(value: string): boolean {
  return value === 'https://json-schema.org/draft/2020-12/schema'
    || value === 'https://json-schema.org/draft/2020-12/schema#';
}

function isDraft7Dialect(value: string): boolean {
  return value === 'http://json-schema.org/draft-07/schema#'
    || value === 'https://json-schema.org/draft-07/schema#';
}

function containsDraft2020Keyword(value: JsonValue): boolean {
  if (Array.isArray(value)) {
    return value.some(containsDraft2020Keyword);
  }
  if (!isJsonObject(value)) {
    return false;
  }
  return Object.keys(value).some((key) => draft2020Keywords.has(key))
    || Object.values(value).some(containsDraft2020Keyword);
}

/** Regular expressions in `pattern` and `patternProperties` must be valid Unicode expressions. */
function assertPatternsCompile(value: JsonValue): void {
  if (Array.isArray(value)) {
    value.forEach(assertPatternsCompile);
    return;
  }
  if (!isJsonObject(value)) {
    return;
  }
  if (typeof value.pattern === 'string') {
    new RegExp(value.pattern, 'u');
  }
  if (isJsonObject(value.patternProperties)) {
    Object.keys(value.patternProperties).forEach((pattern) => new RegExp(pattern, 'u'));
  }
  Object.values(value).forEach(assertPatternsCompile);
}

/**
 * The failing rules, one entry per rule that failed on a value: the path of
 * the value, the keyword and a message. Entries that only report a failing
 * subschema are left out, and an `additionalProperties: false` failure is one
 * entry at the object that has the extra property.
 */
function requestErrorDetails(schema: JsonValue, units: readonly OutputUnit[]): JsonValue {
  const details: JsonValue[] = [];
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index]!;
    if (subschemaKeywords.has(unit.keyword)) {
      continue;
    }
    if (unit.keyword === 'additionalProperties' || unit.keyword === 'unevaluatedProperties') {
      const next = units[index + 1];
      if (next?.keyword !== 'false') {
        continue;
      }
      index += 1;
      if (isDeclaredProperty(schema, unit.keywordLocation, lastSegment(next.instanceLocation))) {
        continue;
      }
      details.push({ instancePath: instancePath(unit.instanceLocation), keyword: unit.keyword, message: unit.error });
      continue;
    }
    details.push({
      instancePath: instancePath(unit.instanceLocation),
      keyword: unit.keyword === 'false' ? 'false schema' : unit.keyword,
      message: unit.error,
    });
  }
  return details;
}

/** A property that the object's own `properties` declares, reported as additional only because its value failed. */
function isDeclaredProperty(schema: JsonValue, keywordLocation: string, property: string): boolean {
  const owner = resolvePointer(schema, keywordLocation.split('/').slice(1, -1));
  return isJsonObject(owner) && isJsonObject(owner.properties) && Object.hasOwn(owner.properties, property);
}

function resolvePointer(schema: JsonValue, segments: readonly string[]): JsonValue | undefined {
  let current: JsonValue | undefined = schema;
  for (const segment of segments.map(decodePointerSegment)) {
    if (Array.isArray(current)) {
      current = current[Number(segment)];
    } else if (isJsonObject(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function instancePath(location: string): string {
  return location.startsWith('#') ? location.slice(1) : location;
}

function lastSegment(location: string): string {
  return decodePointerSegment(location.slice(location.lastIndexOf('/') + 1));
}

function decodePointerSegment(segment: string): string {
  return decodeURIComponent(segment).replaceAll('~1', '/').replaceAll('~0', '~');
}
