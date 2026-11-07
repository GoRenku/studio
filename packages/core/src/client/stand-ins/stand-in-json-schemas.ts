import { hexColorDefinition, setBlockDefinition } from '../set-blocks/set-block-json-schema.js';

export const CAST_STAND_IN_DETAILS = ['beard', 'goatee', 'crown', 'apron', 'longHair', 'hat', 'helmet'] as const;

export const castStandInDefinition = {
  type: 'object',
  required: ['height', 'color', 'details'],
  properties: {
    height: { type: 'number', minimum: 0.5, maximum: 2.6 },
    color: hexColorDefinition,
    details: { type: 'array', uniqueItems: true, maxItems: CAST_STAND_IN_DETAILS.length, items: { enum: CAST_STAND_IN_DETAILS } },
  },
  additionalProperties: false,
} as const;

export const castStandInSchema = {
  $id: 'https://schemas.gorenku.com/studio/cast-stand-in.schema.json',
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  ...castStandInDefinition,
} as const;

export const propStandInSchema = {
  $id: 'https://schemas.gorenku.com/studio/prop-stand-in.schema.json',
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['blocks'],
  properties: {
    blocks: { type: 'array', minItems: 1, maxItems: 400, items: setBlockDefinition },
  },
  additionalProperties: false,
} as const;
