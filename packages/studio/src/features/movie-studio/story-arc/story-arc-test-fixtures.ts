import type { StoryArcResource } from '@gorenku/studio-core/client';

const critique = (summary: string) => ({ summary, evidence: [], suggestions: [] });

/** A two-Scene Story Arc: the first Scene turns, the second was added after the analysis. */
export function storyArcResource(active = true): StoryArcResource {
  return {
    project: {
      title: 'Basilica',
      logline: 'A maker faces the cost of his invention.',
    },
    scenes: [
      {
        id: 'scene_hook',
        productionNumber: '1',
        heading: 'EXT. THEODOSIAN WALLS - DAWN',
        title: 'Bombardment',
      },
      {
        id: 'scene_new',
        productionNumber: '2',
        heading: 'INT. FOUNDRY - NIGHT',
      },
    ],
    activeAnalysis: active
      ? {
          structureModel: 'threeAct',
          title: 'Pressure pass',
          summary: 'The opening begins under pressure.',
          storyLine: {
            castMemberId: 'cast_urban',
            centralValue: 'Urban keeping his craft his own',
            levelNames: { good: 'his own maker', bad: 'in debt', worse: 'owned', worst: 'his craft turned on the city' },
            startLevel: 'good',
          },
          actSegments: [
            {
              role: 'actOne',
              title: 'The Offer',
              synopsis: 'The bargain begins.',
              sceneIds: ['scene_hook'],
              critique: critique('Clear opening.'),
            },
          ],
          keyBeats: [
            { key: 'hook', label: 'Hook', sceneId: 'scene_hook', synopsis: 'The cannon faces the city.', critique: critique('Strong.') },
          ],
          sceneAnalyses: [
            {
              sceneId: 'scene_hook',
              synopsis: 'The cannon faces the city.',
              turn: {
                valueAtStake: 'independence',
                before: 'positive',
                after: 'negative',
                reason: 'Urban takes the Sultan’s gold.',
              },
              storyLineLevel: 'bad',
              conflict: 'Urban against his own pride.',
              critique: critique('The image is clear.'),
            },
          ],
          audienceQuestions: [
            {
              key: 'walls',
              question: 'Will the walls fall?',
              isMain: true,
              raisedInSceneId: 'scene_hook',
            },
          ],
          suggestedScenes: [],
        }
      : null,
    timeline: active
      ? {
          estimatedMinutes: 2,
          storyLine: {
            castMemberId: 'cast_urban',
            castMemberName: 'Urban',
            centralValue: 'Urban keeping his craft his own',
            levelNames: { good: 'his own maker', bad: 'in debt', worse: 'owned', worst: 'his craft turned on the city' },
            startLevel: 'good',
          },
          scenes: [
            { sceneId: 'scene_hook', startPercent: 0, widthPercent: 60, turns: true, storyLineLevel: 'bad' },
            { sceneId: 'scene_new', startPercent: 60, widthPercent: 40, turns: null, storyLineLevel: 'bad' },
          ],
          acts: [{ role: 'actOne', title: 'The Offer', startPercent: 0, endPercent: 60 }],
          beats: [
            {
              key: 'hook',
              label: 'Hook',
              sceneId: 'scene_hook',
              positionPercent: 0,
              usualRange: { startPercent: 0, endPercent: 10, source: 'Save the Cat: the setup is the first 10% of the script.' },
              offsetMinutes: 0,
            },
          ],
          questions: [{ key: 'walls', startPercent: 0, endPercent: 100, answered: false }],
          openQuestionCounts: [{ startPercent: 0, endPercent: 100, count: 1 }],
          peakOpenQuestionCount: 1,
          notes: [
            { kind: 'questionNeverAnswered', tone: 'worthALook', span: { startPercent: 0, endPercent: 100 }, questionKey: 'walls', raisedPercent: 0 },
            { kind: 'storyLineNeverReachesWorst', tone: 'worthALook', lowestLevel: 'bad' },
          ],
        }
      : null,
    activeAnalysisFreshness: 'current',
    needsRefresh: false,
    freshnessHelp: null,
  };
}
