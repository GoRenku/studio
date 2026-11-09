import { describe, expect, it } from 'vitest';
import { fictionalStaging } from '../staging-fixtures';
import { setCameraFields } from '../staging-edits';
import { cameraMoveAt, cameraMoves, makeCameraStill, removeCameraMove, startCameraMove } from './camera-move-edits';

const wideOf = (staging: ReturnType<typeof fictionalStaging>) => staging.cameras[0]!;
const still = { position: [0, 2, 6], aim: [0, 1, 0] };

describe('camera move edits', () => {
  it('finds where a fixed camera travels, between marks whose view changes', () => {
    const staging = fictionalStaging();
    expect(cameraMoves(wideOf(staging))).toEqual([{ startFrame: 120, endFrame: 168 }]);
    expect(cameraMoveAt(wideOf(staging), 140)).toEqual({ startFrame: 120, endFrame: 168 });
    expect(cameraMoveAt(wideOf(staging), 100)).toBeNull();
    expect(cameraMoveAt(wideOf(staging), 168)).toBeNull();
    expect(cameraMoves(staging.cameras[1]!)).toEqual([]);
  });

  it('starts a move by holding the view the camera has there', () => {
    const unmoved = { ...fictionalStaging(), cameras: [{ ...wideOf(fictionalStaging()), marks: [] }] };
    const started = startCameraMove(unmoved, 'wide', 50);
    expect(wideOf(started).marks).toEqual([{ id: 'wide-50', frame: 50, ...still, lens: 30 }]);
    expect(cameraMoves(wideOf(started))).toEqual([]);
    const later = startCameraMove(fictionalStaging(), 'wide', 200);
    expect(wideOf(later).marks.at(-1)).toEqual({ id: 'wide-200', frame: 200, position: [0, 2, 3], aim: [0, 1, 0], lens: 50 });
  });

  it('removes one move and keeps the view until the next move, which now travels from there', () => {
    const second = setCameraFields(startCameraMove(fictionalStaging(), 'wide', 200), 'wide', 230, { position: [1, 2, 3] });
    expect(cameraMoves(wideOf(second))).toEqual([{ startFrame: 120, endFrame: 168 }, { startFrame: 200, endFrame: 230 }]);
    const removed = removeCameraMove(second, 'wide', { startFrame: 120, endFrame: 168 });
    expect(cameraMoves(wideOf(removed))).toEqual([{ startFrame: 200, endFrame: 230 }]);
    expect(wideOf(removed).marks.find((mark) => mark.frame === 200)).toMatchObject({ ...still, lens: 30 });
    const last = removeCameraMove(second, 'wide', { startFrame: 200, endFrame: 230 });
    expect(cameraMoves(wideOf(last))).toEqual([{ startFrame: 120, endFrame: 168 }]);
    expect(wideOf(last).marks.map((mark) => mark.frame)).toEqual([120, 168]);
  });

  it('leaves a still camera with no marks once its last move goes', () => {
    const removed = removeCameraMove(fictionalStaging(), 'wide', { startFrame: 120, endFrame: 168 });
    expect(wideOf(removed)).toMatchObject({ lens: 30, placement: { kind: 'fixed', ...still }, marks: [] });
  });

  it('makes a camera still with the view it has at a frame', () => {
    const stilled = makeCameraStill(fictionalStaging(), 'wide', 168);
    expect(wideOf(stilled)).toMatchObject({ lens: 50, placement: { kind: 'fixed', position: [0, 2, 3], aim: [0, 1, 0] }, marks: [] });
  });
});
