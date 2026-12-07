const nonEmptyString = { type: 'string', minLength: 1 } as const;
const usefulString = { type: 'string', minLength: 3 } as const;
const nonEmptyStrings = { type: 'array', minItems: 1, items: nonEmptyString } as const;
const sceneIds = { type: 'array', minItems: 1, items: nonEmptyString } as const;
const beatRole = {
  enum: ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution'],
} as const;
const storyLineLevel = { enum: ['good', 'bad', 'worse', 'worst'] } as const;
const valueCharge = { enum: ['positive', 'negative'] } as const;
const evidence = closed(['text'], { sceneId: nonEmptyString, text: usefulString });
const critique = closed(['summary', 'evidence', 'suggestions'], {
  summary: usefulString,
  strengths: nonEmptyStrings,
  concerns: nonEmptyStrings,
  evidence: { type: 'array', minItems: 1, items: evidence },
  suggestions: { type: 'array', minItems: 1, items: usefulString },
});
const critiqued = {
  synopsis: usefulString,
  critique,
} as const;
const storyLine = closed(['castMemberId', 'centralValue', 'levelNames', 'startLevel'], {
  castMemberId: nonEmptyString,
  centralValue: usefulString,
  levelNames: closed(['good', 'bad', 'worse', 'worst'], {
    good: nonEmptyString,
    bad: nonEmptyString,
    worse: nonEmptyString,
    worst: nonEmptyString,
  }),
  startLevel: storyLineLevel,
});
const sceneTurn = closed(['valueAtStake', 'before', 'after', 'reason'], {
  valueAtStake: nonEmptyString,
  before: valueCharge,
  after: valueCharge,
  reason: usefulString,
});
const audienceQuestion = closed(['key', 'question', 'isMain', 'raisedInSceneId'], {
  key: { type: 'string', pattern: '^[a-z][A-Za-z0-9-]*$' },
  question: usefulString,
  isMain: { type: 'boolean' },
  raisedInSceneId: nonEmptyString,
  answeredInSceneId: nonEmptyString,
  answer: usefulString,
});

export const screenplayAnalysisSchema = {
  $id: 'https://schemas.gorenku.com/studio/screenplay-analysis.schema.json',
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  ...closed(
    ['structureModel', 'title', 'summary', 'storyLine', 'actSegments', 'keyBeats', 'sceneAnalyses', 'audienceQuestions', 'suggestedScenes'],
    {
      structureModel: { const: 'threeAct' },
      title: nonEmptyString,
      summary: usefulString,
      storyLine,
      actSegments: {
        type: 'array', minItems: 3, maxItems: 3, items: closed(
          ['role', 'title', 'synopsis', 'sceneIds', 'critique'],
          {
            role: { enum: ['actOne', 'actTwo', 'actThree'] },
            title: nonEmptyString,
            sceneIds,
            ...critiqued,
          },
        ),
      },
      keyBeats: {
        type: 'array', minItems: 9, maxItems: 9, items: closed(
          ['key', 'label', 'synopsis', 'critique'],
          { key: beatRole, label: nonEmptyString, sceneId: nonEmptyString, ...critiqued },
        ),
      },
      sceneGroups: {
        type: 'array', minItems: 1, items: closed(
          ['title', 'synopsis', 'sceneIds', 'critique'],
          { title: nonEmptyString, sceneIds, beatRole, ...critiqued },
        ),
      },
      sceneAnalyses: {
        type: 'array', minItems: 1, items: closed(
          ['sceneId', 'synopsis', 'turn', 'storyLineLevel', 'critique'],
          { sceneId: nonEmptyString, beatRole, turn: sceneTurn, storyLineLevel, conflict: usefulString, ...critiqued },
        ),
      },
      audienceQuestions: { type: 'array', minItems: 1, items: audienceQuestion },
      suggestedScenes: {
        type: 'array', items: closed(
          ['placement', 'title', 'purpose', 'synopsis', 'rationale'],
          {
            placement: {
              oneOf: [
                closed(['beforeSceneId'], { beforeSceneId: nonEmptyString }),
                closed(['afterSceneId'], { afterSceneId: nonEmptyString }),
              ],
            },
            title: nonEmptyString,
            purpose: usefulString,
            synopsis: usefulString,
            rationale: usefulString,
          },
        ),
      },
    },
  ),
} as const;

function closed<
  TRequired extends readonly string[],
  TProperties extends Record<string, unknown>,
>(required: TRequired, properties: TProperties) {
  return { type: 'object', required, properties, additionalProperties: false } as const;
}
