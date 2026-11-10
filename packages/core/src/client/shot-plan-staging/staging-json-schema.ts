import {
  setBlockDefinition,
  stageFloorPointDefinition,
  stagePoint3Definition,
  stagingKeyDefinition,
  stagingLabelDefinition,
} from '../set-blocks/set-block-json-schema.js';
import { castStandInDefinition } from '../stand-ins/stand-in-json-schemas.js';

export const STAGING_BODY_POSES = ['stand', 'sit', 'kneel'] as const;
export const STAGING_TORSO_POSES = ['upright', 'lean'] as const;
export const STAGING_ARMS_POSES = ['rest', 'point', 'reach', 'raiseArm', 'gesture', 'working'] as const;
export const STAGING_CARD_EDGES = ['north', 'south', 'east', 'west'] as const;

/** Bounded sizes enforced on every write. */
export const STAGING_LIMITS = {
  marks: 2000,
  cameras: 64,
  cuts: 256,
  coverage: 256,
  dialogue: 500,
  seconds: 3600,
} as const;

const id = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$' } as const;
const entityId = { type: 'string', minLength: 1, maxLength: 128, pattern: '\\S' } as const;
const frame = { type: 'integer', minimum: 0 } as const;
const degrees = { type: 'number', minimum: -360, maximum: 360 } as const;
const cue = { type: 'string', minLength: 1, maxLength: 1000, pattern: '\\S' } as const;

const figureRef = {
  oneOf: [
    {
      type: 'object',
      required: ['kind', 'castMemberId'],
      properties: { kind: { const: 'cast' }, castMemberId: entityId },
      additionalProperties: false,
    },
    {
      type: 'object',
      required: ['kind', 'key'],
      properties: { kind: { const: 'extra' }, key: stagingKeyDefinition },
      additionalProperties: false,
    },
  ],
} as const;

const targetRef = {
  oneOf: [
    ...figureRef.oneOf,
    {
      type: 'object',
      required: ['kind', 'propId'],
      properties: { kind: { const: 'prop' }, propId: entityId },
      additionalProperties: false,
    },
    {
      type: 'object',
      required: ['kind', 'key'],
      properties: { kind: { enum: ['dressing', 'camera'] }, key: stagingKeyDefinition },
      additionalProperties: false,
    },
  ],
} as const;

const figureMark = {
  type: 'object',
  required: ['id', 'frame'],
  properties: {
    id,
    frame,
    position: stageFloorPointDefinition,
    facing: degrees,
    turnTo: targetRef,
    body: { enum: STAGING_BODY_POSES },
    torso: { enum: STAGING_TORSO_POSES },
    arms: { enum: STAGING_ARMS_POSES },
    lookAt: { oneOf: [{ type: 'null' }, targetRef] },
    blendFrames: { type: 'integer', minimum: 0, maximum: 2400 },
    cue,
  },
  not: { required: ['facing', 'turnTo'] },
  additionalProperties: false,
} as const;

const objectMark = {
  type: 'object',
  required: ['id', 'frame'],
  properties: {
    id,
    frame,
    position: stagePoint3Definition,
    yaw: degrees,
    unroll: { type: 'number', minimum: 0, maximum: 1 },
    cue,
  },
  additionalProperties: false,
} as const;

const cameraMark = {
  type: 'object',
  required: ['id', 'frame'],
  properties: {
    id,
    frame,
    position: stagePoint3Definition,
    aim: stagePoint3Definition,
    lens: { type: 'number', minimum: 8, maximum: 300 },
    cue,
  },
  additionalProperties: false,
} as const;

const marks = (item: object) => ({ type: 'array', maxItems: STAGING_LIMITS.marks, items: item }) as const;

export const shotPlanStagingSchema = {
  $id: 'https://schemas.gorenku.com/studio/shot-plan-staging.schema.json',
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: [
    'frameRate', 'frameCount', 'output', 'locationId', 'cast', 'extras', 'props',
    'dressing', 'cameras', 'cuts', 'dialogue', 'description',
  ],
  properties: {
    frameRate: {
      type: 'object',
      required: ['numerator', 'denominator'],
      properties: {
        numerator: { type: 'integer', minimum: 1, maximum: 240000 },
        denominator: { type: 'integer', minimum: 1, maximum: 1001 },
      },
      additionalProperties: false,
    },
    frameCount: { type: 'integer', minimum: 1 },
    output: {
      type: 'object',
      required: ['width', 'height'],
      properties: {
        width: { type: 'integer', minimum: 320, maximum: 3840, multipleOf: 2 },
        height: { type: 'integer', minimum: 180, maximum: 2160, multipleOf: 2 },
      },
      additionalProperties: false,
    },
    locationId: { oneOf: [{ type: 'null' }, entityId] },
    cast: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['castMemberId', 'marks'],
        properties: { castMemberId: entityId, marks: { ...marks(figureMark), minItems: 1 } },
        additionalProperties: false,
      },
    },
    extras: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['key', 'label', 'standIn', 'marks'],
        properties: {
          key: stagingKeyDefinition,
          label: stagingLabelDefinition,
          standIn: castStandInDefinition,
          marks: { ...marks(figureMark), minItems: 1 },
        },
        additionalProperties: false,
      },
    },
    props: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['propId', 'marks'],
        properties: { propId: entityId, marks: { ...marks(objectMark), minItems: 1 } },
        additionalProperties: false,
      },
    },
    dressing: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['key', 'label', 'marks'],
        properties: {
          key: stagingKeyDefinition,
          label: stagingLabelDefinition,
          blocks: { type: 'array', minItems: 1, maxItems: 400, items: setBlockDefinition },
          imageCard: {
            type: 'object',
            required: ['assetFileId', 'size', 'unrollFrom'],
            properties: {
              assetFileId: entityId,
              size: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number', exclusiveMinimum: 0, maximum: 50 },
              },
              unrollFrom: { enum: STAGING_CARD_EDGES },
            },
            additionalProperties: false,
          },
          marks: { ...marks(objectMark), minItems: 1 },
        },
        oneOf: [{ required: ['blocks'] }, { required: ['imageCard'] }],
        additionalProperties: false,
      },
    },
    cameras: {
      type: 'array',
      minItems: 1,
      maxItems: STAGING_LIMITS.cameras,
      items: {
        type: 'object',
        required: ['key', 'label', 'lens', 'placement', 'marks'],
        properties: {
          key: stagingKeyDefinition,
          label: stagingLabelDefinition,
          lens: { type: 'number', minimum: 8, maximum: 300 },
          placement: {
            oneOf: [
              {
                type: 'object',
                required: ['kind', 'position', 'aim'],
                properties: { kind: { const: 'fixed' }, position: stagePoint3Definition, aim: stagePoint3Definition },
                additionalProperties: false,
              },
              {
                type: 'object',
                required: ['kind', 'subjects', 'heading', 'distance', 'height', 'aimHeight', 'lookAhead'],
                properties: {
                  kind: { const: 'follow' },
                  subjects: { type: 'array', minItems: 1, maxItems: 8, items: figureRef },
                  heading: degrees,
                  distance: { type: 'number', minimum: 0.2, maximum: 200 },
                  height: { type: 'number', minimum: -50, maximum: 200 },
                  aimHeight: { type: 'number', minimum: -50, maximum: 200 },
                  lookAhead: { type: 'number', minimum: -50, maximum: 50 },
                },
                additionalProperties: false,
              },
            ],
          },
          marks: marks(cameraMark),
          fullLength: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    },
    cuts: {
      type: 'array',
      minItems: 1,
      maxItems: STAGING_LIMITS.cuts,
      items: {
        type: 'object',
        required: ['id', 'frame', 'camera'],
        properties: { id, frame, camera: stagingKeyDefinition, label: stagingLabelDefinition },
        additionalProperties: false,
      },
    },
    coverage: {
      type: 'array',
      maxItems: STAGING_LIMITS.coverage,
      items: {
        type: 'object',
        required: ['id', 'camera', 'startFrame', 'endFrame'],
        properties: { id, camera: stagingKeyDefinition, startFrame: frame, endFrame: frame },
        additionalProperties: false,
      },
    },
    dialogue: {
      type: 'array',
      maxItems: STAGING_LIMITS.dialogue,
      items: {
        type: 'object',
        required: ['id', 'speaker', 'startFrame', 'endFrame', 'text'],
        properties: {
          id,
          speaker: figureRef,
          startFrame: frame,
          endFrame: frame,
          text: { type: 'string', minLength: 1, maxLength: 4000, pattern: '\\S' },
          audio: {
            type: 'object',
            required: ['assetFileId'],
            properties: { assetFileId: entityId, offsetSeconds: { type: 'number', minimum: 0, maximum: 36000 } },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
    description: { type: 'string', maxLength: 20000 },
  },
  additionalProperties: false,
} as const;
