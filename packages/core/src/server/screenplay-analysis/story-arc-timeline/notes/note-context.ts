import type { ScreenplayAnalysis } from '../../../../client/screenplay-analysis/model.js';
import type {
  StoryArcNote,
  StoryArcTimelineAct,
  StoryArcTimelineBeat,
  StoryArcTimelineQuestion,
  StoryArcTimelineScene,
} from '../../../../client/screenplay-analysis/story-arc-timeline.js';

/** Everything the note finders read: the analysis and its placement on the film. */
export interface StoryArcNoteContext {
  analysis: ScreenplayAnalysis;
  estimatedMinutes: number;
  scenes: readonly StoryArcTimelineScene[];
  acts: readonly StoryArcTimelineAct[];
  beats: readonly StoryArcTimelineBeat[];
  questions: readonly StoryArcTimelineQuestion[];
  removedQuestionKeys: readonly string[];
}

export type StoryArcNoteFinder = (context: StoryArcNoteContext) => StoryArcNote[];

export function minutesFor(context: StoryArcNoteContext, percent: number): number {
  return percent * context.estimatedMinutes / 100;
}
