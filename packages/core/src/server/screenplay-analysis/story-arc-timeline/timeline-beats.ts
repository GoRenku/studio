import type { ScreenplayAnalysis } from '../../../client/screenplay-analysis/model.js';
import type {
  StoryArcBeatRange,
  StoryArcTimelineBeat,
  StoryArcTimelineScene,
} from '../../../client/screenplay-analysis/story-arc-timeline.js';
import { BEAT_RANGE_TOLERANCE_PERCENT, STORY_BEAT_ORDER, STORY_BEAT_RANGES } from './beat-ranges.js';

/** All nine beats in story order. A beat sits at the start of its Scene. */
export function timelineBeats(
  analysis: ScreenplayAnalysis,
  sceneById: ReadonlyMap<string, StoryArcTimelineScene>,
  estimatedMinutes: number,
): StoryArcTimelineBeat[] {
  return STORY_BEAT_ORDER.flatMap((key) => {
    const beat = analysis.keyBeats.find((entry) => entry.key === key);
    if (!beat) { return []; }
    const scene = beat.sceneId ? sceneById.get(beat.sceneId) : undefined;
    const usualRange = STORY_BEAT_RANGES[key];
    const positionPercent = scene ? scene.startPercent : null;
    return [{
      key,
      label: beat.label,
      sceneId: scene ? scene.sceneId : null,
      positionPercent,
      usualRange,
      offsetMinutes: positionPercent === null ? 0 : offsetPercent(positionPercent, usualRange) * estimatedMinutes / 100,
    }];
  });
}

function offsetPercent(positionPercent: number, range: StoryArcBeatRange): number {
  const offset = positionPercent < range.startPercent
    ? positionPercent - range.startPercent
    : positionPercent > range.endPercent
      ? positionPercent - range.endPercent
      : 0;
  return Math.abs(offset) < BEAT_RANGE_TOLERANCE_PERCENT ? 0 : offset;
}
