export const SET_BLOCK_SHAPES = ['box', 'cylinder', 'sphere', 'wedge'] as const;

export const stagePoint3Definition = {
  type: 'array',
  minItems: 3,
  maxItems: 3,
  items: { type: 'number', minimum: -1000, maximum: 1000 },
} as const;

export const stageFloorPointDefinition = {
  type: 'array',
  minItems: 2,
  maxItems: 2,
  items: { type: 'number', minimum: -1000, maximum: 1000 },
} as const;

export const hexColorDefinition = { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' } as const;

export const stagingKeyDefinition = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
  pattern: '^[a-z0-9][a-z0-9-]*$',
} as const;

export const stagingLabelDefinition = { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' } as const;

export const setBlockDefinition = {
  type: 'object',
  required: ['shape', 'position', 'size', 'color'],
  properties: {
    shape: { enum: SET_BLOCK_SHAPES },
    position: stagePoint3Definition,
    size: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: { type: 'number', exclusiveMinimum: 0, maximum: 500 },
    },
    yaw: { type: 'number', minimum: -360, maximum: 360 },
    color: hexColorDefinition,
  },
  additionalProperties: false,
} as const;
