import { setBlockDefinition, stagingKeyDefinition, stagingLabelDefinition } from '../set-blocks/set-block-json-schema.js';

export const LOCATION_SET_LAYOUT_BLOCK_LIMIT = 4000;

export const locationSetLayoutSchema = {
  $id: 'https://schemas.gorenku.com/studio/location-set-layout.schema.json',
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['objects'],
  properties: {
    objects: {
      type: 'array',
      maxItems: 500,
      items: {
        type: 'object',
        required: ['key', 'label', 'blocks'],
        properties: {
          key: stagingKeyDefinition,
          label: stagingLabelDefinition,
          blocks: { type: 'array', minItems: 1, maxItems: LOCATION_SET_LAYOUT_BLOCK_LIMIT, items: setBlockDefinition },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
} as const;
