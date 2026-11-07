import { framesToSeconds } from './scene/staging-entities';

/** A frame as seconds with two decimals, the way the timeline labels times. */
export function formatTime(frame: number, rate: { numerator: number; denominator: number }): string {
  return `${framesToSeconds(frame, rate).toFixed(2)} s`;
}
