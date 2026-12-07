import type { CSSProperties, PointerEvent } from 'react';

/** Width of the label column to the left of every lane. */
export const STORY_ARC_LABEL_WIDTH_PX = 176;

/** Places an element over a span of the film, in percent. */
export function spanStyle(startPercent: number, endPercent: number): CSSProperties {
  return { left: `${startPercent}%`, width: `${Math.max(endPercent - startPercent, 0)}%` };
}

export function pointStyle(percent: number): CSSProperties {
  return { left: `${percent}%` };
}

/** Pixel x of a percent of the film within a plot of the given width. */
export function percentToX(percent: number, plotWidth: number): number {
  return (percent / 100) * plotWidth;
}

/** The percent of the film under the pointer, or null outside the plot column. */
export function pointerPercent(event: PointerEvent<HTMLElement>): number | null {
  const bounds = event.currentTarget.getBoundingClientRect();
  const plotWidth = bounds.width - STORY_ARC_LABEL_WIDTH_PX;
  if (plotWidth <= 0) return null;
  const percent = ((event.clientX - bounds.left - STORY_ARC_LABEL_WIDTH_PX) / plotWidth) * 100;
  return percent < 0 || percent > 100 ? null : percent;
}

/** A rough width for a short label, to decide whether it fits beside a mark. */
export function estimatedTextWidth(text: string, fontSizePx = 11): number {
  return text.length * fontSizePx * 0.56;
}
