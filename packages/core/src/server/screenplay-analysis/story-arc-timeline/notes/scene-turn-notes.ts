import type { StoryArcNote, StoryArcTimelineScene } from '../../../../client/screenplay-analysis/story-arc-timeline.js';
import { sceneEndPercent } from '../timeline-scenes.js';
import { minutesFor, type StoryArcNoteFinder } from './note-context.js';

/** Only the longest runs get a note, and only when they last at least half a minute. */
const SEPARATE_RUN_NOTES = 2;
const SHORTEST_RUN_MINUTES = 0.5;
/** A run longer than this share of the film is worth a look. */
const LONG_RUN_PERCENT = 4;

export const sceneTurnNotes: StoryArcNoteFinder = (context) =>
  runsWithoutChange(context.scenes)
    .sort((left, right) => runLength(right) - runLength(left))
    .slice(0, SEPARATE_RUN_NOTES)
    .filter((run) => minutesFor(context, runLength(run)) >= SHORTEST_RUN_MINUTES)
    .map((run): StoryArcNote => ({
      kind: 'scenesWithoutChange',
      tone: runLength(run) > LONG_RUN_PERCENT ? 'worthALook' : 'forInformation',
      span: { startPercent: run[0]!.startPercent, endPercent: sceneEndPercent(run.at(-1)!) },
      firstSceneId: run[0]!.sceneId,
      lastSceneId: run.at(-1)!.sceneId,
      startPercent: run[0]!.startPercent,
      endPercent: sceneEndPercent(run.at(-1)!),
      minutes: minutesFor(context, runLength(run)),
    }));

/** Consecutive analysed Scenes in which nothing changes. A Scene without an analysis ends a run. */
function runsWithoutChange(scenes: readonly StoryArcTimelineScene[]): StoryArcTimelineScene[][] {
  const runs: StoryArcTimelineScene[][] = [];
  let run: StoryArcTimelineScene[] = [];
  for (const scene of scenes) {
    if (scene.turns === false) {
      run.push(scene);
      continue;
    }
    if (run.length > 0) { runs.push(run); }
    run = [];
  }
  if (run.length > 0) { runs.push(run); }
  return runs;
}

function runLength(run: readonly StoryArcTimelineScene[]): number {
  return sceneEndPercent(run.at(-1)!) - run[0]!.startPercent;
}
