import type { StoryArcNote } from '../../../../client/screenplay-analysis/story-arc-timeline.js';

/** Notes with a place on the chart come first, left to right by their middle; the rest keep their order. */
export function orderStoryArcNotes(notes: readonly StoryArcNote[]): StoryArcNote[] {
  const middle = (note: StoryArcNote) => (note.span!.startPercent + note.span!.endPercent) / 2;
  const placed = notes.filter((note) => note.span).sort((left, right) => middle(left) - middle(right));
  return [...placed, ...notes.filter((note) => !note.span)];
}
