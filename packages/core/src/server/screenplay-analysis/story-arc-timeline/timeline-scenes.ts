import type { ScreenplayAnalysis } from '../../../client/screenplay-analysis/model.js';
import type { StoryArcTimelineScene } from '../../../client/screenplay-analysis/story-arc-timeline.js';
import type { ScreenplayLength } from '../../screenplay/length/screenplay-length.js';

/**
 * Places the current screenplay's Scenes. A Scene with no analysis entry was
 * added after the analysis: it has no turn, and the story line holds through it.
 */
export function timelineScenes(analysis: ScreenplayAnalysis, length: ScreenplayLength): StoryArcTimelineScene[] {
  const analysisBySceneId = new Map(analysis.sceneAnalyses.map((entry) => [entry.sceneId, entry]));
  let level = analysis.storyLine.startLevel;
  return length.scenes.map((scene) => {
    const entry = analysisBySceneId.get(scene.sceneId);
    level = entry?.storyLineLevel ?? level;
    return {
      sceneId: scene.sceneId,
      startPercent: scene.startShare * 100,
      widthPercent: scene.share * 100,
      turns: entry ? entry.turn.before !== entry.turn.after : null,
      storyLineLevel: level,
    };
  });
}

export const sceneEndPercent = (scene: StoryArcTimelineScene): number => scene.startPercent + scene.widthPercent;
