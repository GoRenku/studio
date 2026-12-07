import type {
  AudienceQuestion,
  ScreenplayAnalysis,
  ScreenplayAnalysisBeatRole,
  ScreenplayAnalysisKeyBeat,
  ScreenplaySceneAnalysis,
  StoryArcResource,
  StoryArcTimeline,
  StoryArcTimelineBeat,
  StoryArcTimelineQuestion,
  StoryArcTimelineScene,
} from '@gorenku/studio-core/client';

export type StoryArcSceneEntry = StoryArcResource['scenes'][number];

/** Read-only lookups over the analysis and its Core-placed timeline, for drawing and copy. */
export interface StoryArcLookup {
  timeline: StoryArcTimeline;
  analysis: ScreenplayAnalysis;
  sceneById: ReadonlyMap<string, StoryArcSceneEntry>;
  sceneAnalysisById: ReadonlyMap<string, ScreenplaySceneAnalysis>;
  timelineSceneById: ReadonlyMap<string, StoryArcTimelineScene>;
  questionByKey: ReadonlyMap<string, AudienceQuestion>;
  timelineQuestionByKey: ReadonlyMap<string, StoryArcTimelineQuestion>;
  beatByKey: ReadonlyMap<ScreenplayAnalysisBeatRole, StoryArcTimelineBeat>;
  keyBeatByKey: ReadonlyMap<ScreenplayAnalysisBeatRole, ScreenplayAnalysisKeyBeat>;
}

export function buildStoryArcLookup(
  resource: StoryArcResource,
  analysis: ScreenplayAnalysis,
  timeline: StoryArcTimeline,
): StoryArcLookup {
  return {
    timeline,
    analysis,
    sceneById: new Map(resource.scenes.map((scene) => [scene.id, scene])),
    sceneAnalysisById: new Map(analysis.sceneAnalyses.map((entry) => [entry.sceneId, entry])),
    timelineSceneById: new Map(timeline.scenes.map((scene) => [scene.sceneId, scene])),
    questionByKey: new Map(analysis.audienceQuestions.map((question) => [question.key, question])),
    timelineQuestionByKey: new Map(timeline.questions.map((question) => [question.key, question])),
    beatByKey: new Map(timeline.beats.map((beat) => [beat.key, beat])),
    keyBeatByKey: new Map(analysis.keyBeats.map((beat) => [beat.key, beat])),
  };
}

/** The Core-placed Scene under a position, for the hover detail. */
export function timelineSceneAt(lookup: StoryArcLookup, percent: number): StoryArcTimelineScene | undefined {
  const { scenes } = lookup.timeline;
  return scenes.find((scene) => percent >= scene.startPercent && percent < scene.startPercent + scene.widthPercent)
    ?? scenes.at(-1);
}

/** The questions open at a position: raised at or before it and not yet answered. */
export function questionsOpenAt(lookup: StoryArcLookup, percent: number): AudienceQuestion[] {
  return lookup.timeline.questions
    .filter((question) => question.startPercent <= percent && percent < question.endPercent)
    .flatMap((question) => lookup.questionByKey.get(question.key) ?? []);
}
