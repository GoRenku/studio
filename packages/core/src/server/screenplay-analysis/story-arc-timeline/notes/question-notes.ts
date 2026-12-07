import type { StoryArcNote } from '../../../../client/screenplay-analysis/story-arc-timeline.js';
import { questionEventPercents } from '../timeline-questions.js';
import { sceneEndPercent } from '../timeline-scenes.js';
import { minutesFor, type StoryArcNoteContext, type StoryArcNoteFinder } from './note-context.js';

/** A stretch longer than this with no question raised or answered is worth a look. */
const LONG_SILENCE_PERCENT = 12;

export const questionNotes: StoryArcNoteFinder = (context) => [
  ...neverAnswered(context),
  ...mainQuestionsAnswered(context),
  ...silence(context),
  ...needReanalysis(context),
];

function neverAnswered({ questions }: StoryArcNoteContext): StoryArcNote[] {
  return questions.filter((question) => !question.answered).map((question) => ({
    kind: 'questionNeverAnswered',
    tone: 'worthALook',
    span: { startPercent: question.startPercent, endPercent: 100 },
    questionKey: question.key,
    raisedPercent: question.startPercent,
  }));
}

function mainQuestionsAnswered({ analysis, questions, scenes, beats }: StoryArcNoteContext): StoryArcNote[] {
  const placed = new Set(questions.map((question) => question.key));
  const climaxSceneId = beats.find((beat) => beat.key === 'climax')?.sceneId ?? null;
  return analysis.audienceQuestions.flatMap((question) => {
    const scene = scenes.find((entry) => entry.sceneId === question.answeredInSceneId);
    if (!question.isMain || !placed.has(question.key) || !scene) { return []; }
    return [{
      kind: 'mainQuestionAnswered',
      tone: scene.sceneId === climaxSceneId ? 'passes' : 'forInformation',
      span: { startPercent: scene.startPercent, endPercent: sceneEndPercent(scene) },
      questionKey: question.key,
      sceneId: scene.sceneId,
      positionPercent: scene.startPercent,
      climaxSceneId,
    }];
  });
}

/** The longest stretch with no question raised or answered. */
function silence(context: StoryArcNoteContext): StoryArcNote[] {
  const points = questionEventPercents(context.questions);
  const gaps = points.slice(1).map((endPercent, index) => ({ startPercent: points[index]!, endPercent }));
  const longest = gaps.reduce((best, gap) =>
    gap.endPercent - gap.startPercent > best.endPercent - best.startPercent ? gap : best);
  const length = longest.endPercent - longest.startPercent;
  if (length <= 0) { return []; }
  return [{
    kind: 'questionSilence',
    tone: length > LONG_SILENCE_PERCENT ? 'worthALook' : 'forInformation',
    span: longest,
    ...longest,
    minutes: minutesFor(context, length),
  }];
}

function needReanalysis({ removedQuestionKeys }: StoryArcNoteContext): StoryArcNote[] {
  return removedQuestionKeys.length === 0 ? [] : [{
    kind: 'questionsNeedReanalysis',
    tone: 'forInformation',
    questionKeys: [...removedQuestionKeys],
  }];
}
