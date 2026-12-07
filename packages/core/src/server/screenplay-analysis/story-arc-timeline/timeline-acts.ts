import type { ScreenplayAnalysis } from '../../../client/screenplay-analysis/model.js';
import type {
  StoryArcTimelineAct,
  StoryArcTimelineScene,
} from '../../../client/screenplay-analysis/story-arc-timeline.js';
import { sceneEndPercent } from './timeline-scenes.js';

/** Each act spans its Scenes that are still in the screenplay. An act with none is left out. */
export function timelineActs(
  analysis: ScreenplayAnalysis,
  sceneById: ReadonlyMap<string, StoryArcTimelineScene>,
): StoryArcTimelineAct[] {
  return analysis.actSegments.flatMap((segment) => {
    const scenes = segment.sceneIds.flatMap((sceneId) => sceneById.get(sceneId) ?? []);
    if (scenes.length === 0) { return []; }
    return [{
      role: segment.role,
      title: segment.title,
      startPercent: Math.min(...scenes.map((scene) => scene.startPercent)),
      endPercent: Math.max(...scenes.map(sceneEndPercent)),
    }];
  });
}
