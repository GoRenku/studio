import { z } from 'zod';
import { GENERATION_TYPES, isMediaPurpose, type MediaPurpose } from '@gorenku/studio-core/client';

const routeChoiceIdentity = z.string().min(1).max(512);

const mediaPurposeSchema = z.string().refine(isMediaPurpose, 'Unknown media purpose.').transform((value) => value as MediaPurpose);

export const routeChooseSchema = z.object({
  project: routeChoiceIdentity,
  purpose: mediaPurposeSchema,
  generationType: z.enum(GENERATION_TYPES),
  defaultModelList: z.string().min(1).max(4096).describe('The media-producer Skill\'s references/default-models.json: its absolute path, or skill:media-producer/references/default-models.json for the bundled skills.'),
  suggested: z.object({
    provider: routeChoiceIdentity,
    model: routeChoiceIdentity.describe('A model key from the Default Model List.'),
  }).strict().optional().describe('Preselect this provider and model instead of the generation type default.'),
}).strict();

export const routeRespondSchema = z.object({
  choiceId: routeChoiceIdentity,
  choice: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('chosen'), provider: routeChoiceIdentity, model: routeChoiceIdentity }).strict(),
    z.object({ kind: z.literal('canceled') }).strict(),
  ]),
  saveAsProjectDefault: z.boolean(),
  chooseRouteBeforeGenerating: z.boolean(),
}).strict();

export const routeConsumeSchema = z.object({ choiceId: routeChoiceIdentity }).strict();
