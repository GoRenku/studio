import type { StoryArcNote } from '@gorenku/studio-core/client';
import { formatMinutes, formatShortMinutes, roundPercent, sceneName, sceneRangeName } from './story-arc-format';
import type { StoryArcLookup } from './story-arc-lookup';
import { DEFAULT_BEAT_LABELS, STORY_LINE_LEVEL_LABELS } from './story-structure-labels';

export interface StoryArcNoteCopy {
  tag: string;
  text: string;
}

type NoteOfKind<TKind extends StoryArcNote['kind']> = Extract<StoryArcNote, { kind: TKind }>;

type NoteCopyBuilders = {
  [TKind in StoryArcNote['kind']]: (note: NoteOfKind<TKind>, lookup: StoryArcLookup) => StoryArcNoteCopy;
};

const lateOrEarly = (offsetMinutes: number) => (offsetMinutes > 0 ? 'late' : 'early');

function questionText(lookup: StoryArcLookup, key: string): string {
  return lookup.questionByKey.get(key)?.question ?? key;
}

const NOTE_COPY: NoteCopyBuilders = {
  actProportions: (note) => ({
    tag: 'Acts',
    text: `The three acts take ${note.shares.map(roundPercent).join(' / ')}% of the film; most films are near 25 / 50 / 25. The middle act runs from ${roundPercent(note.middleAct.startPercent)}% to ${roundPercent(note.middleAct.endPercent)}%.`,
  }),
  beatOutsideRange: (note) => ({
    tag: 'Beat',
    text: `${DEFAULT_BEAT_LABELS[note.beat]} comes ${roundPercent(note.positionPercent)}% of the way in; the usual range is ${note.usualRange.startPercent}–${note.usualRange.endPercent}%. That's about ${formatMinutes(Math.abs(note.offsetMinutes))} ${lateOrEarly(note.offsetMinutes)}.`,
  }),
  beatsSlightlyOutside: (note) => ({
    tag: 'Beats',
    text: `Also outside their usual range, by less: ${note.beats
      .map((beat) => `${DEFAULT_BEAT_LABELS[beat.beat]} (about ${formatShortMinutes(Math.abs(beat.offsetMinutes))} ${lateOrEarly(beat.offsetMinutes)})`)
      .join(', ')}.`,
  }),
  beatsAllInRange: () => ({ tag: 'Beats', text: 'All nine beats fall inside their usual ranges.' }),
  storyLineHold: (note, lookup) => ({
    tag: 'Story line',
    text: `The story line doesn't move from ${roundPercent(note.startPercent)}% to ${roundPercent(note.endPercent)}% of the film${
      note.firstSceneId
        ? ` (${sceneRangeName(lookup.sceneById.get(note.firstSceneId), lookup.sceneById.get(note.lastSceneId ?? note.firstSceneId))})`
        : ''
    }, about ${formatMinutes(note.minutes)}.`,
  }),
  storyLineReachesWorst: (note, lookup) => ({
    tag: 'Story line',
    text: `It reaches Worst, “${lookup.timeline.storyLine.levelNames.worst}”, in ${sceneName(lookup.sceneById.get(note.sceneId))}, ${roundPercent(note.positionPercent)}% in, as McKee advises.`,
  }),
  storyLineNeverReachesWorst: (note, lookup) => ({
    tag: 'Story line',
    text: `The lowest the story line goes is ${STORY_LINE_LEVEL_LABELS[note.lowestLevel]}, “${lookup.timeline.storyLine.levelNames[note.lowestLevel]}”. McKee's advice is to reach Worst (“${lookup.timeline.storyLine.levelNames.worst}”) before the end.`,
  }),
  questionNeverAnswered: (note, lookup) => ({
    tag: 'Question',
    text: `Never answered: “${questionText(lookup, note.questionKey)}” (raised ${roundPercent(note.raisedPercent)}% in).`,
  }),
  mainQuestionAnswered: (note, lookup) => {
    const question = questionText(lookup, note.questionKey);
    const scene = sceneName(lookup.sceneById.get(note.sceneId));
    if (note.sceneId === note.climaxSceneId) {
      return {
        tag: 'Question',
        text: `The main question, “${question}”, is answered in the climax (${scene}, ${roundPercent(note.positionPercent)}% in).`,
      };
    }
    const climax = note.climaxSceneId
      ? `the climax is ${sceneName(lookup.sceneById.get(note.climaxSceneId))}`
      : 'no climax scene is marked';
    return {
      tag: 'Question',
      text: `The main question, “${question}”, is answered in ${scene}, ${roundPercent(note.positionPercent)}% in; ${climax}.`,
    };
  },
  questionSilence: (note) => ({
    tag: 'Questions',
    text: `From ${roundPercent(note.startPercent)}% to ${roundPercent(note.endPercent)}% of the film (about ${formatMinutes(note.minutes)}), no question is raised and none is answered.`,
  }),
  scenesWithoutChange: (note, lookup) => ({
    tag: 'Scenes',
    text: `Nothing changes in ${sceneRangeName(lookup.sceneById.get(note.firstSceneId), lookup.sceneById.get(note.lastSceneId))}, from ${roundPercent(note.startPercent)}% to ${roundPercent(note.endPercent)}% of the film (about ${formatMinutes(note.minutes)}).`,
  }),
  questionsNeedReanalysis: (note) => ({
    tag: 'Questions',
    text: `${note.questionKeys.length === 1 ? 'One question belongs' : `${note.questionKeys.length} questions belong`} to scenes removed after the analysis, so the chart leaves ${note.questionKeys.length === 1 ? 'it' : 'them'} out. Ask your agent to analyze the screenplay again.`,
  }),
};

export function storyArcNoteCopy(note: StoryArcNote, lookup: StoryArcLookup): StoryArcNoteCopy {
  const build = NOTE_COPY[note.kind] as (note: StoryArcNote, lookup: StoryArcLookup) => StoryArcNoteCopy;
  return build(note, lookup);
}
