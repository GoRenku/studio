export const DEGREES = Math.PI / 180;

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;
/** Smoothstep: eases in and out over 0..1. */
export const smooth = (amount: number) => {
  const u = clamp(amount, 0, 1);
  return u * u * (3 - 2 * u);
};
/** Wraps an angle to -π..π. */
export const wrapAngle = (angle: number) => ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
export const lerpAngle = (from: number, to: number, amount: number) => from + wrapAngle(to - from) * amount;
export const lerpPair = (from: [number, number], to: [number, number], amount: number): [number, number] =>
  [lerp(from[0], to[0], amount), lerp(from[1], to[1], amount)];

/** Eases a move: in from rest, out to rest, both, or neither when it joins another move. */
export function easeMove(amount: number, fromRest: boolean, toRest: boolean): number {
  const u = clamp(amount, 0, 1);
  if (fromRest && toRest) return smooth(u);
  if (fromRest) return 1 - Math.cos(u * Math.PI / 2);
  if (toRest) return Math.sin(u * Math.PI / 2);
  return u;
}

/** The angle (counterclockwise seen from above, 0 = north) that faces from one floor point toward another. */
export function headingToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

export interface ArrivalKey<T> {
  frame: number;
  value: T;
}

/**
 * Samples arrival keys: a value travels from the previous key and arrives at
 * the next key's frame. Before the first key it holds the first value.
 */
export function sampleArrivals(keys: ArrivalKey<number[]>[], frame: number): number[] {
  const first = keys[0]!;
  if (frame <= first.frame) return [...first.value];
  for (let index = 0; index < keys.length - 1; index += 1) {
    const from = keys[index]!;
    const to = keys[index + 1]!;
    if (frame < to.frame) {
      const amount = smooth((frame - from.frame) / (to.frame - from.frame));
      return from.value.map((value, axis) => lerp(value, to.value[axis]!, amount));
    }
  }
  return [...keys[keys.length - 1]!.value];
}

/** A stable small number from a string, used to offset repeating gestures between figures. */
export function seedOf(text: string): number {
  let seed = 0;
  for (let index = 0; index < text.length; index += 1) {
    seed = (seed * 31 + text.charCodeAt(index)) % 997;
  }
  return seed / 97;
}
