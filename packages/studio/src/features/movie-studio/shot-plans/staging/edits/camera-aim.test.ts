import { describe, expect, it } from 'vitest';
import { atHeight, cameraAim, eyeHeightView, movedTo, panToward, withPan, withTilt } from './camera-aim';

const pose = { position: [0, 2, 6] as [number, number, number], aim: [0, 1, 0] as [number, number, number], lens: 32 };
const close = (value: number) => Math.round(value * 10) / 10;

describe('camera aim', () => {
  it('reads pan and tilt from the aim point', () => {
    const aim = cameraAim(pose);
    expect(close(aim.pan)).toBe(0);
    expect(close(aim.tilt)).toBe(-9.5);
    expect(close(aim.distance)).toBe(6.1);
    expect(close(cameraAim({ position: [0, 1.5, 0], aim: [-2, 1.5, 0] }).pan)).toBe(90);
    expect(close(cameraAim({ position: [0, 1.5, 0], aim: [2, 1.5, 0] }).pan)).toBe(-90);
  });

  it('pans without changing the tilt and tilts without changing the pan', () => {
    const panned = { ...pose, ...withPan(pose, 90) };
    expect(close(cameraAim(panned).pan)).toBe(90);
    expect(close(cameraAim(panned).tilt)).toBe(-9.5);
    const level = { ...pose, ...withTilt(pose, 0) };
    expect(level.aim[1]).toBe(2);
    expect(close(cameraAim(level).pan)).toBe(0);
  });

  it('turns toward a floor point left or right only', () => {
    const turned = { ...pose, ...panToward(pose, { x: 6, z: 6 }) };
    expect(close(cameraAim(turned).pan)).toBe(-90);
    expect(close(cameraAim(turned).tilt)).toBe(-9.5);
  });

  it('keeps pointing the same way when raised or moved', () => {
    const raised = { ...pose, ...atHeight(pose, 3) };
    expect(raised.position).toEqual([0, 3, 6]);
    expect(raised.aim).toEqual([0, 2, 0]);
    const moved = { ...pose, ...movedTo(pose, { x: 1.5, z: 4 }) };
    expect(moved.position).toEqual([1.5, 2, 4]);
    expect(moved.aim).toEqual([1.5, 1, -2]);
  });

  it('starts a new camera at eye height, at most 4 m back from the middle of the view', () => {
    expect(eyeHeightView({ position: [0, 12, 15], aim: [0, 1, 0] })).toEqual({ position: [0, 1.6, 4], aim: [0, 1, 0] });
    expect(eyeHeightView({ position: [2, 5, 0], aim: [0, 1, 0] })).toEqual({ position: [2, 1.6, 0], aim: [0, 1, 0] });
    expect(eyeHeightView({ position: [0, 20, 0], aim: [0, 0, 0] })).toEqual({ position: [0, 1.6, 4], aim: [0, 0, 0] });
  });
});
