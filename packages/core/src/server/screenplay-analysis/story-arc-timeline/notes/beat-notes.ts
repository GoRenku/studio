import type { StoryArcNote, StoryArcTimelineBeat } from '../../../../client/screenplay-analysis/story-arc-timeline.js';
import type { StoryArcNoteFinder } from './note-context.js';

/** Only the beats furthest from their usual range get a note of their own. */
const SEPARATE_BEAT_NOTES = 3;

type PlacedBeat = StoryArcTimelineBeat & { sceneId: string; positionPercent: number };

export const beatNotes: StoryArcNoteFinder = ({ beats, scenes }) => {
  const outside = beats
    .filter((beat): beat is PlacedBeat => beat.positionPercent !== null && beat.offsetMinutes !== 0)
    .sort((left, right) => Math.abs(right.offsetMinutes) - Math.abs(left.offsetMinutes));
  if (outside.length === 0) { return [{ kind: 'beatsAllInRange', tone: 'passes' }]; }
  const widthOf = (sceneId: string) => scenes.find((scene) => scene.sceneId === sceneId)?.widthPercent ?? 0;
  const separate: StoryArcNote[] = outside.slice(0, SEPARATE_BEAT_NOTES).map((beat) => ({
    kind: 'beatOutsideRange',
    tone: 'worthALook',
    span: { startPercent: beat.positionPercent, endPercent: beat.positionPercent + widthOf(beat.sceneId) },
    beat: beat.key,
    positionPercent: beat.positionPercent,
    usualRange: beat.usualRange,
    offsetMinutes: beat.offsetMinutes,
  }));
  const rest = outside.slice(SEPARATE_BEAT_NOTES);
  return rest.length === 0 ? separate : [...separate, {
    kind: 'beatsSlightlyOutside',
    tone: 'forInformation',
    beats: rest.map((beat) => ({ beat: beat.key, offsetMinutes: beat.offsetMinutes })),
  }];
};
