import type { Scene } from '../../../client/screenplay/model.js';
import { sceneLines } from './scene-lines.js';
import { SCREENPLAY_LINES_PER_MINUTE } from './screenplay-line-layout.js';

export interface SceneLength {
  sceneId: string;
  lines: number;
  /** Share of the screenplay before this Scene, from 0 to 1. */
  startShare: number;
  /** This Scene's share of the screenplay, from 0 to 1. */
  share: number;
}

export interface ScreenplayLength {
  totalLines: number;
  /** About one minute per 55-line page; accurate only to within about 20%. */
  estimatedMinutes: number;
  scenes: SceneLength[];
}

/**
 * Measures each Scene's share of the screenplay in standard script layout.
 * Opening elements before the first Scene belong to no Scene and are not
 * counted.
 */
export function measureScreenplayLength(scenes: readonly Scene[]): ScreenplayLength {
  const lines = scenes.map(sceneLines);
  const totalLines = lines.reduce((total, sceneTotal) => total + sceneTotal, 0);
  let before = 0;
  return {
    totalLines,
    estimatedMinutes: totalLines / SCREENPLAY_LINES_PER_MINUTE,
    scenes: scenes.map((scene, index) => {
      const sceneTotal = lines[index]!;
      const length = {
        sceneId: scene.id,
        lines: sceneTotal,
        startShare: totalLines === 0 ? 0 : before / totalLines,
        share: totalLines === 0 ? 0 : sceneTotal / totalLines,
      };
      before += sceneTotal;
      return length;
    }),
  };
}
