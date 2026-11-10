import { describe, expect, it } from 'vitest';
import { stagingCameraOnAirThroughout, stagingCameraRuns, stagingCoverageSpans, stagingOnAirSpans, stagingRecordingFrameCount } from './camera-runs.js';
import type { ShotPlanStaging } from './types.js';

/** The cuts of Urban Basilica's First Patron staging, with the whisper coverage. */
function firstPatron(coverage: ShotPlanStaging['coverage']): Pick<ShotPlanStaging, 'cameras' | 'cuts' | 'coverage' | 'frameCount'> {
  const camera = (key: string) => ({ key, label: key, lens: 50, placement: { kind: 'fixed' as const, position: [0, 0, 0] as [number, number, number], aim: [0, 0, -1] as [number, number, number] }, marks: [] });
  return {
    frameCount: 720,
    cameras: ['wide', 'insert', 'loukas-close', 'emperor-close', 'urban-close'].map(camera),
    cuts: [
      { id: 'master-opening', frame: 0, camera: 'wide' },
      { id: 'gun-insert', frame: 100, camera: 'insert' },
      { id: 'loukas-close', frame: 172, camera: 'loukas-close' },
      { id: 'emperor-close', frame: 254, camera: 'emperor-close' },
      { id: 'urban-list-close', frame: 310, camera: 'urban-close' },
      { id: 'master-return', frame: 466, camera: 'wide' },
    ],
    coverage,
  };
}

describe('camera runs', () => {
  it('lists each cut on air until the next cut or the end', () => {
    expect(stagingOnAirSpans(firstPatron(undefined)).map((span) => [span.camera, span.startFrame, span.endFrame])).toEqual([
      ['wide', 0, 100], ['insert', 100, 172], ['loukas-close', 172, 254], ['emperor-close', 254, 310], ['urban-close', 310, 466], ['wide', 466, 720],
    ]);
  });

  it('films a separate stretch of extra coverage as its own run', () => {
    const staging = firstPatron([{ id: 'whisper', camera: 'loukas-close', startFrame: 576, endFrame: 720 }]);
    expect(stagingCameraRuns(staging).filter((run) => run.camera === 'loukas-close')).toEqual([
      { camera: 'loukas-close', startFrame: 172, endFrame: 254, onAir: [{ startFrame: 172, endFrame: 254 }], extra: [] },
      { camera: 'loukas-close', startFrame: 576, endFrame: 720, onAir: [], extra: [{ startFrame: 576, endFrame: 720 }] },
    ]);
    expect(stagingCoverageSpans(staging)).toEqual([{ camera: 'loukas-close', startFrame: 576, endFrame: 720 }]);
  });

  it('films a bar stretched past its cut whole', () => {
    const staging = firstPatron([{ id: 'urban-handles', camera: 'urban-close', startFrame: 300, endFrame: 480 }]);
    expect(stagingCameraRuns(staging).find((run) => run.camera === 'urban-close')).toEqual({
      camera: 'urban-close', startFrame: 300, endFrame: 480,
      onAir: [{ startFrame: 310, endFrame: 466 }],
      extra: [{ startFrame: 300, endFrame: 310 }, { startFrame: 466, endFrame: 480 }],
    });
    expect(stagingCoverageSpans(staging)).toEqual([{ camera: 'urban-close', startFrame: 300, endFrame: 480 }]);
  });

  it('merges touching spans and films nothing extra when the cuts already show the coverage', () => {
    const staging = firstPatron([
      { id: 'inside', camera: 'wide', startFrame: 10, endFrame: 90 },
      { id: 'touching', camera: 'insert', startFrame: 172, endFrame: 200 },
    ]);
    expect(stagingCameraRuns(staging).filter((run) => run.camera === 'wide').map((run) => run.extra)).toEqual([[], []]);
    expect(stagingCameraRuns(staging).find((run) => run.camera === 'insert')).toMatchObject({ startFrame: 100, endFrame: 200, extra: [{ startFrame: 172, endFrame: 200 }] });
    expect(stagingCoverageSpans(staging)).toEqual([{ camera: 'insert', startFrame: 100, endFrame: 200 }]);
  });

  it('films a full-length camera whole, taking in its extra coverage', () => {
    const staging = firstPatron([
      { id: 'whisper', camera: 'loukas-close', startFrame: 576, endFrame: 720 },
      { id: 'urban-handles', camera: 'urban-close', startFrame: 300, endFrame: 480 },
    ]);
    staging.cameras = staging.cameras.map((camera) => (camera.key === 'loukas-close' ? { ...camera, fullLength: true } : camera));
    expect(stagingCoverageSpans(staging)).toEqual([
      { camera: 'loukas-close', startFrame: 0, endFrame: 720 },
      { camera: 'urban-close', startFrame: 300, endFrame: 480 },
    ]);
    expect(stagingRecordingFrameCount(staging)).toBe(720 + 720 + 180);
    expect(stagingCameraRuns(staging).filter((run) => run.camera === 'loukas-close').map((run) => [run.startFrame, run.endFrame])).toEqual([[172, 254], [576, 720]]);
  });

  it('orders full-length videos by camera after earlier coverage', () => {
    const staging = firstPatron([{ id: 'early', camera: 'urban-close', startFrame: 0, endFrame: 40 }]);
    staging.cameras = staging.cameras.map((camera) => (['insert', 'emperor-close'].includes(camera.key) ? { ...camera, fullLength: true } : camera));
    expect(stagingCoverageSpans(staging).map((span) => [span.camera, span.startFrame, span.endFrame])).toEqual([
      ['insert', 0, 720], ['emperor-close', 0, 720], ['urban-close', 0, 40],
    ]);
  });

  it('films no extra video for a full-length camera the cuts keep on air throughout', () => {
    const staging = { ...firstPatron(undefined), cuts: [{ id: 'oner', frame: 0, camera: 'wide' }] };
    staging.cameras = staging.cameras.map((camera) => (camera.key === 'wide' ? { ...camera, fullLength: true } : camera));
    expect(stagingCameraOnAirThroughout(staging, 'wide')).toBe(true);
    expect(stagingCameraOnAirThroughout(firstPatron(undefined), 'wide')).toBe(false);
    expect(stagingCoverageSpans(staging)).toEqual([]);
  });
});
