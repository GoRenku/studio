import { z } from 'zod';

const previsVideoIdentity = z.string().min(1).max(512);

export const previsVideoChooseSchema = z.object({
  project: previsVideoIdentity,
  shotPlanId: previsVideoIdentity.describe('The Previs plan whose videos to show.'),
  previsRevisionId: previsVideoIdentity.optional().describe('Show only this revision\'s videos; omit to show every revision\'s videos, newest first.'),
}).strict();

export const previsVideoChoiceSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('chosen'), previsRevisionId: previsVideoIdentity, coverageVideoId: previsVideoIdentity.nullable() }).strict(),
  z.object({ status: z.literal('canceled') }).strict(),
]);

export const previsVideoRespondSchema = z.object({
  chooserId: previsVideoIdentity,
  choice: previsVideoChoiceSchema,
}).strict();

export const previsVideoConsumeSchema = z.object({ chooserId: previsVideoIdentity }).strict();
