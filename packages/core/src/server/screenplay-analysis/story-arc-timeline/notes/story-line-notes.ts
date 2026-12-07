import { STORY_LINE_LEVELS, type StoryLineLevel } from '../../../../client/screenplay-analysis/model.js';
import type { StoryArcNote } from '../../../../client/screenplay-analysis/story-arc-timeline.js';
import { sceneEndPercent } from '../timeline-scenes.js';
import { minutesFor, type StoryArcNoteContext, type StoryArcNoteFinder } from './note-context.js';

/** A story line that holds for more than a quarter of the film is worth a look. */
const LONG_HOLD_PERCENT = 25;

export const storyLineNotes: StoryArcNoteFinder = (context) => [
  ...longestHold(context),
  worstLevelNote(context),
];

/** The longest stretch between two Scenes that move the story line. */
function longestHold(context: StoryArcNoteContext): StoryArcNote[] {
  const { scenes, analysis } = context;
  if (scenes.length === 0) { return []; }
  const holds: Array<{ startPercent: number; endPercent: number; first: number; last: number }> = [];
  let level = analysis.storyLine.startLevel;
  let startPercent = 0;
  let first = 0;
  scenes.forEach((scene, index) => {
    if (scene.storyLineLevel !== level) {
      holds.push({ startPercent, endPercent: scene.startPercent, first, last: index - 1 });
      startPercent = sceneEndPercent(scene);
      first = index + 1;
    }
    level = scene.storyLineLevel;
  });
  holds.push({ startPercent, endPercent: 100, first, last: scenes.length - 1 });
  const hold = holds.reduce((longest, entry) =>
    entry.endPercent - entry.startPercent > longest.endPercent - longest.startPercent ? entry : longest);
  const length = hold.endPercent - hold.startPercent;
  return [{
    kind: 'storyLineHold',
    tone: length > LONG_HOLD_PERCENT ? 'worthALook' : 'forInformation',
    span: { startPercent: hold.startPercent, endPercent: hold.endPercent },
    startPercent: hold.startPercent,
    endPercent: hold.endPercent,
    minutes: minutesFor(context, length),
    ...(hold.last >= hold.first
      ? { firstSceneId: scenes[hold.first]!.sceneId, lastSceneId: scenes[hold.last]!.sceneId }
      : {}),
  }];
}

/** McKee's advice: the story line reaches its worst level before the end. */
function worstLevelNote({ scenes, analysis }: StoryArcNoteContext): StoryArcNote {
  const worst = scenes.find((scene) => scene.turns !== null && scene.storyLineLevel === 'worst');
  if (worst) {
    return {
      kind: 'storyLineReachesWorst',
      tone: 'passes',
      span: { startPercent: worst.startPercent, endPercent: sceneEndPercent(worst) },
      sceneId: worst.sceneId,
      positionPercent: worst.startPercent,
    };
  }
  const analysed = scenes.filter((scene) => scene.turns !== null);
  const levels: StoryLineLevel[] = analysed.length > 0
    ? analysed.map((scene) => scene.storyLineLevel)
    : [analysis.storyLine.startLevel];
  return {
    kind: 'storyLineNeverReachesWorst',
    tone: 'worthALook',
    lowestLevel: STORY_LINE_LEVELS[Math.max(...levels.map((entry) => STORY_LINE_LEVELS.indexOf(entry)))]!,
  };
}
