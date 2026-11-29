import { GENERATION_TYPES } from '../../client/generation-types.js';
import { castingSettingsSchema } from '../../client/casting/schemas.js';

export const PROJECT_SETTINGS_VERSION = 10;

const generationTypeModelSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      additionalProperties: false,
      required: ['key', 'name'],
      properties: {
        key: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[a-z0-9]+(?:[.-][a-z0-9]+)*$' },
        name: { type: 'string', minLength: 1, maxLength: 128 },
      },
    },
  ],
} as const;

const generationTypeSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'provider',
    'model',
    'chooseRouteBeforeGenerating',
    'askBeforeGenerating',
    'runGenerationsConcurrently',
    'maxConcurrentGenerations',
  ],
  properties: {
    provider: {
      anyOf: [
        { type: 'null' },
        { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
      ],
    },
    model: generationTypeModelSchema,
    chooseRouteBeforeGenerating: { type: 'boolean' },
    askBeforeGenerating: { type: 'boolean' },
    runGenerationsConcurrently: { type: 'boolean' },
    maxConcurrentGenerations: { type: 'integer', minimum: 1, maximum: 5 },
  },
} as const;

export const projectSettingsSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['version', 'screenplayImport', 'generation', 'casting'],
  properties: {
    version: { const: PROJECT_SETTINGS_VERSION },
    screenplayImport: {
      type: 'object',
      additionalProperties: false,
      required: [
        'createContinuitySubjects',
        'generateContinuityImages',
        'runScreenplayAnalysis',
        'generateSceneBeats',
        'generateBeatStoryboardImages',
      ],
      properties: {
        createContinuitySubjects: { type: 'boolean' },
        generateContinuityImages: { type: 'boolean' },
        runScreenplayAnalysis: { type: 'boolean' },
        generateSceneBeats: { type: 'boolean' },
        generateBeatStoryboardImages: { type: 'boolean' },
      },
    },
    generation: {
      type: 'object',
      additionalProperties: false,
      required: [
        'enableProviderPromptExpansion',
        ...GENERATION_TYPES,
      ],
      properties: {
        enableProviderPromptExpansion: { type: 'boolean' },
        ...Object.fromEntries(GENERATION_TYPES.map((generationType) => [generationType, generationTypeSchema])),
      },
    },
    casting: { $ref: castingSettingsSchema.$id },
  },
} as const;
