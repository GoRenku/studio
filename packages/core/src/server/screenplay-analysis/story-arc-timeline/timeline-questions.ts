import type { AudienceQuestion } from '../../../client/screenplay-analysis/model.js';
import type {
  StoryArcOpenQuestionCount,
  StoryArcTimelineQuestion,
  StoryArcTimelineScene,
} from '../../../client/screenplay-analysis/story-arc-timeline.js';
import { sceneEndPercent } from './timeline-scenes.js';

export interface TimelineQuestions {
  questions: StoryArcTimelineQuestion[];
  /** Questions whose raising or answering Scene was removed after the analysis. */
  removedQuestionKeys: string[];
  openQuestionCounts: StoryArcOpenQuestionCount[];
  peakOpenQuestionCount: number;
}

/**
 * Each question is open from the start of the Scene raising it to the end of
 * the Scene answering it, or to the end of the film.
 */
export function timelineQuestions(
  audienceQuestions: readonly AudienceQuestion[],
  sceneById: ReadonlyMap<string, StoryArcTimelineScene>,
): TimelineQuestions {
  const questions: StoryArcTimelineQuestion[] = [];
  const removedQuestionKeys: string[] = [];
  for (const question of audienceQuestions) {
    const raising = sceneById.get(question.raisedInSceneId);
    const answering = question.answeredInSceneId ? sceneById.get(question.answeredInSceneId) : undefined;
    if (!raising || (question.answeredInSceneId && !answering)) {
      removedQuestionKeys.push(question.key);
      continue;
    }
    questions.push({
      key: question.key,
      startPercent: raising.startPercent,
      endPercent: answering ? sceneEndPercent(answering) : 100,
      answered: answering !== undefined,
    });
  }
  const openQuestionCounts = countOpenQuestions(questions);
  return {
    questions,
    removedQuestionKeys,
    openQuestionCounts,
    peakOpenQuestionCount: Math.max(0, ...openQuestionCounts.map((step) => step.count)),
  };
}

/** Between consecutive question events, the number of questions open at the midpoint. */
function countOpenQuestions(questions: readonly StoryArcTimelineQuestion[]): StoryArcOpenQuestionCount[] {
  const points = questionEventPercents(questions);
  return points.slice(1).map((endPercent, index) => {
    const startPercent = points[index]!;
    const middle = (startPercent + endPercent) / 2;
    return {
      startPercent,
      endPercent,
      count: questions.filter((question) => question.startPercent <= middle && middle < question.endPercent).length,
    };
  });
}

/** 0, every raise, every answer and 100, in order and without repeats. */
export function questionEventPercents(questions: readonly StoryArcTimelineQuestion[]): number[] {
  const events = questions.flatMap((question) =>
    question.answered ? [question.startPercent, question.endPercent] : [question.startPercent]);
  return [...new Set([0, ...events, 100])].sort((left, right) => left - right);
}
