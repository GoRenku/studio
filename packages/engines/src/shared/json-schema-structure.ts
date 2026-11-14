import type { Schema } from '@cfworker/json-schema';

const INSTANCE_TYPES = ['array', 'boolean', 'integer', 'null', 'number', 'object', 'string'];
const SUBSCHEMA = { $ref: '#/$defs/schema' };
const SUBSCHEMA_MAP = { type: 'object', additionalProperties: SUBSCHEMA };
const SUBSCHEMA_LIST = { type: 'array', minItems: 1, items: SUBSCHEMA };
const COUNT = { type: 'integer', minimum: 0 };
const BOUND = { type: ['number', 'boolean'] };

/**
 * The shape every provider schema must have: the keywords the request
 * validator understands, each with a value of the right kind. It is not a full
 * dialect meta-schema; it refuses what would make validation meaningless, such
 * as an unknown instance type or a keyword whose value is not a schema.
 */
export const JSON_SCHEMA_STRUCTURE: Schema = {
  $ref: '#/$defs/schema',
  $defs: {
    schema: { anyOf: [{ type: 'boolean' }, { $ref: '#/$defs/schemaObject' }] },
    schemaObject: {
      type: 'object',
      properties: {
        $schema: { type: 'string' },
        $id: { type: 'string' },
        $ref: { type: 'string' },
        $defs: SUBSCHEMA_MAP,
        definitions: SUBSCHEMA_MAP,
        type: {
          anyOf: [
            { enum: INSTANCE_TYPES },
            { type: 'array', items: { enum: INSTANCE_TYPES }, uniqueItems: true },
          ],
        },
        enum: { type: 'array' },
        properties: SUBSCHEMA_MAP,
        patternProperties: SUBSCHEMA_MAP,
        additionalProperties: SUBSCHEMA,
        unevaluatedProperties: SUBSCHEMA,
        propertyNames: SUBSCHEMA,
        required: { type: 'array', items: { type: 'string' } },
        dependentRequired: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
        dependentSchemas: SUBSCHEMA_MAP,
        items: { anyOf: [SUBSCHEMA, { type: 'array', items: SUBSCHEMA }] },
        prefixItems: { type: 'array', items: SUBSCHEMA },
        additionalItems: SUBSCHEMA,
        unevaluatedItems: SUBSCHEMA,
        contains: SUBSCHEMA,
        allOf: SUBSCHEMA_LIST,
        anyOf: SUBSCHEMA_LIST,
        oneOf: SUBSCHEMA_LIST,
        not: SUBSCHEMA,
        if: SUBSCHEMA,
        then: SUBSCHEMA,
        else: SUBSCHEMA,
        minimum: { type: 'number' },
        maximum: { type: 'number' },
        exclusiveMinimum: BOUND,
        exclusiveMaximum: BOUND,
        multipleOf: { type: 'number', exclusiveMinimum: 0 },
        minLength: COUNT,
        maxLength: COUNT,
        minItems: COUNT,
        maxItems: COUNT,
        minContains: COUNT,
        maxContains: COUNT,
        minProperties: COUNT,
        maxProperties: COUNT,
        uniqueItems: { type: 'boolean' },
        pattern: { type: 'string' },
        format: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
      },
    },
  },
} as Schema;
