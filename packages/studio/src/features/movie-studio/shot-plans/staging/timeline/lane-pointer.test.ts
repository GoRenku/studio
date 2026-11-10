import { describe, expect, it } from 'vitest';
import { frameAtPointer, laneScale } from './lane-pointer';

describe('lane geometry', () => {
  it('gives the final frame the same span as every other frame, up to the exclusive end', () => {
    const scale = laneScale(240);
    expect(parseFloat(scale.span(239, 240))).toBeCloseTo(100 / 240);
    expect(scale.span(239, 240)).toBe(scale.span(0, 1));
    expect(parseFloat(scale.at(239)) + parseFloat(scale.span(239, 240))).toBeCloseTo(100);
    expect(scale.at(240)).toBe('100%');
    expect(laneScale(1).span(0, 1)).toBe('100%');
  });

  it('maps displayed frame positions back to frames and clamps the right edge to the final frame', () => {
    const lane = { getBoundingClientRect: () => ({ left: 10, width: 480 }) } as HTMLElement;
    const scale = laneScale(240);
    for (const frame of [0, 24, 120, 239]) {
      const x = 10 + parseFloat(scale.at(frame)) / 100 * 480;
      expect(frameAtPointer(lane, x, 240)).toBe(frame);
    }
    expect(frameAtPointer(lane, 500, 240)).toBe(239);
    expect(frameAtPointer(lane, 0, 240)).toBe(0);
    expect(frameAtPointer(lane, 490, 1)).toBe(0);
  });
});
