import { stagingCameraRuns } from '@gorenku/studio-core/client';
import { describe, expect, it } from 'vitest';
import { fictionalStaging } from '../staging-fixtures';
import { addCoverage, addCoverageFrom, coverageAt, filmsAt, removeCoverage, setRunEdge, slideCoverage } from './coverage-edits';
import { setCutCamera } from './cut-edits';

const runsOf = (staging: ReturnType<typeof fictionalStaging>, camera: string) =>
  stagingCameraRuns(staging).filter((run) => run.camera === camera).map((run) => [run.startFrame, run.endFrame, run.extra.length > 0]);

describe('coverage edits', () => {
  it('adds a separate stretch and joins stretches that overlap or touch', () => {
    const once = addCoverage(fictionalStaging(), 'follow', { startFrame: 200, endFrame: 160 });
    expect(once.coverage).toEqual([{ id: 'coverage-follow-160', camera: 'follow', startFrame: 160, endFrame: 200 }]);
    const joined = addCoverage(once, 'follow', { startFrame: 200, endFrame: 230 });
    expect(joined.coverage).toEqual([{ id: 'coverage-follow-160', camera: 'follow', startFrame: 160, endFrame: 230 }]);
    expect(runsOf(joined, 'follow')).toEqual([[24, 120, false], [160, 230, true]]);
    expect(coverageAt(joined, 'follow', 229)?.id).toBe('coverage-follow-160');
    expect(coverageAt(joined, 'follow', 230)).toBeNull();
  });

  it('films from a frame up to the next cut, and knows when a camera already films', () => {
    const staging = fictionalStaging();
    expect(filmsAt(staging, 'follow', 50)).toBe(true);
    expect(filmsAt(staging, 'follow', 150)).toBe(false);
    const late = addCoverageFrom(staging, 'follow', 150);
    expect(late.coverage).toEqual([{ id: 'coverage-follow-150', camera: 'follow', startFrame: 150, endFrame: 240 }]);
    expect(filmsAt(late, 'follow', 150)).toBe(true);
    expect(addCoverageFrom(staging, 'wide', 30).coverage).toEqual([{ id: 'coverage-wide-30', camera: 'wide', startFrame: 30, endFrame: 120 }]);
  });

  it('drops a stretch the cuts already show', () => {
    const staging = addCoverage(fictionalStaging(), 'follow', { startFrame: 40, endFrame: 100 });
    expect(staging.coverage).toBeUndefined();
  });

  it('preserves saved coverage temporarily covered by cuts when editing another stretch', () => {
    const saved = addCoverage(fictionalStaging(), 'wide', { startFrame: 40, endFrame: 100 });
    const covered = setCutCamera(saved, 'walk', 'wide');
    // The entire scene now uses Wide, hiding the saved coverage.
    const added = addCoverage(covered, 'wide', { startFrame: 180, endFrame: 220 });
    expect(added.coverage).toEqual(saved.coverage);
    const separate = addCoverage(covered, 'follow', { startFrame: 180, endFrame: 220 });
    // Sliding that separate stretch onto its on-air interval keeps the saved intent too.
    const onAir = setCutCamera(separate, 'back', 'follow');
    const moved = slideCoverage(onAir, 'coverage-follow-180', 10);
    expect(moved.coverage).toContainEqual(saved.coverage![0]);
    expect(moved.coverage).toContainEqual({ id: 'coverage-follow-180', camera: 'follow', startFrame: 190, endFrame: 230 });
    const restored = setCutCamera(moved, 'walk', 'follow');
    expect(runsOf(restored, 'wide')).toContainEqual([40, 100, true]);
  });

  it('preserves a hidden stretch of the same camera when adding and resizing separate coverage', () => {
    const saved = addCoverage(fictionalStaging(), 'wide', { startFrame: 40, endFrame: 100 });
    const covered = setCutCamera(setCutCamera(saved, 'walk', 'wide'), 'back', 'follow');
    const added = addCoverage(covered, 'wide', { startFrame: 180, endFrame: 220 });
    const resized = setRunEdge(added, 'wide', { startFrame: 180, endFrame: 220 }, 'end', 230);
    expect(resized.coverage).toContainEqual(saved.coverage![0]);
    expect(resized.coverage).toContainEqual({ id: 'coverage-wide-180', camera: 'wide', startFrame: 180, endFrame: 230 });
  });

  it('stretches a run past its cut and stops shrinking at the part the cuts show', () => {
    const run = { startFrame: 24, endFrame: 120 };
    const longer = setRunEdge(fictionalStaging(), 'follow', run, 'end', 140);
    expect(longer.coverage).toEqual([{ id: 'coverage-follow-24', camera: 'follow', startFrame: 24, endFrame: 140 }]);
    expect(runsOf(longer, 'follow')).toEqual([[24, 140, true]]);
    const earlier = setRunEdge(longer, 'follow', { startFrame: 24, endFrame: 140 }, 'start', 12);
    expect(earlier.coverage).toEqual([{ id: 'coverage-follow-24', camera: 'follow', startFrame: 12, endFrame: 140 }]);
    const back = setRunEdge(earlier, 'follow', { startFrame: 12, endFrame: 140 }, 'end', 60);
    expect(runsOf(back, 'follow')).toEqual([[12, 120, true]]);
    const none = setRunEdge(back, 'follow', { startFrame: 12, endFrame: 120 }, 'start', 50);
    expect(none.coverage).toBeUndefined();
  });

  it('slides a stretch, keeping its length inside the scene and joining one it lands on', () => {
    const staging = addCoverage(addCoverage(fictionalStaging(), 'follow', { startFrame: 150, endFrame: 170 }), 'follow', { startFrame: 200, endFrame: 220 });
    expect(slideCoverage(staging, 'coverage-follow-150', 10).coverage).toEqual([
      { id: 'coverage-follow-150', camera: 'follow', startFrame: 160, endFrame: 180 },
      { id: 'coverage-follow-200', camera: 'follow', startFrame: 200, endFrame: 220 },
    ]);
    expect(slideCoverage(staging, 'coverage-follow-200', 500).coverage?.at(-1)).toEqual({ id: 'coverage-follow-200', camera: 'follow', startFrame: 220, endFrame: 240 });
    expect(slideCoverage(staging, 'coverage-follow-150', -500).coverage?.[0]).toMatchObject({ startFrame: 0, endFrame: 20 });
    expect(slideCoverage(staging, 'coverage-follow-150', 40).coverage).toEqual([{ id: 'coverage-follow-150', camera: 'follow', startFrame: 190, endFrame: 220 }]);
  });

  it('removes one stretch', () => {
    const staging = addCoverage(addCoverage(fictionalStaging(), 'follow', { startFrame: 150, endFrame: 170 }), 'wide', { startFrame: 40, endFrame: 60 });
    expect(removeCoverage(staging, 'coverage-follow-150').coverage).toEqual([{ id: 'coverage-wide-40', camera: 'wide', startFrame: 40, endFrame: 60 }]);
  });
});
