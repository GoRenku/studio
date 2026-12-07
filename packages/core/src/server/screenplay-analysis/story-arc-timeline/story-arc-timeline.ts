import type { CastMember } from '../../../client/cast-members.js';
import type { ScreenplayAnalysis } from '../../../client/screenplay-analysis/model.js';
import type { StoryArcTimeline } from '../../../client/screenplay-analysis/story-arc-timeline.js';
import type { Scene } from '../../../client/screenplay/model.js';
import { measureScreenplayLength } from '../../screenplay/length/screenplay-length.js';
import { findStoryArcNotes } from './notes/story-arc-notes.js';
import { timelineActs } from './timeline-acts.js';
import { timelineBeats } from './timeline-beats.js';
import { timelineQuestions } from './timeline-questions.js';
import { timelineScenes } from './timeline-scenes.js';

export interface StoryArcTimelineInput {
  analysis: ScreenplayAnalysis;
  /** The current screenplay's Scenes, in order. */
  scenes: readonly Scene[];
  castMembers: ReadonlyArray<Pick<CastMember, 'id' | 'name'>>;
}

/** Places the active analysis on the current screenplay and finds the places worth a look. */
export function buildStoryArcTimeline({ analysis, scenes, castMembers }: StoryArcTimelineInput): StoryArcTimeline {
  const length = measureScreenplayLength(scenes);
  const placedScenes = timelineScenes(analysis, length);
  const sceneById = new Map(placedScenes.map((scene) => [scene.sceneId, scene]));
  const acts = timelineActs(analysis, sceneById);
  const beats = timelineBeats(analysis, sceneById, length.estimatedMinutes);
  const { questions, removedQuestionKeys, openQuestionCounts, peakOpenQuestionCount } =
    timelineQuestions(analysis.audienceQuestions, sceneById);
  return {
    estimatedMinutes: length.estimatedMinutes,
    storyLine: {
      ...analysis.storyLine,
      castMemberName: castMembers.find((member) => member.id === analysis.storyLine.castMemberId)?.name ?? null,
    },
    scenes: placedScenes,
    acts,
    beats,
    questions,
    openQuestionCounts,
    peakOpenQuestionCount,
    notes: findStoryArcNotes({
      analysis,
      estimatedMinutes: length.estimatedMinutes,
      scenes: placedScenes,
      acts,
      beats,
      questions,
      removedQuestionKeys,
    }),
  };
}
