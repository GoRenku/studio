import type { StoryArcNoteTone } from '@gorenku/studio-core/client';

/** Fill for a note marker, by tone. */
export const NOTE_TONE_FILL: Record<StoryArcNoteTone, string> = {
  worthALook: 'bg-(--story-arc-worse) text-background',
  passes: 'bg-(--story-arc-better) text-background',
  forInformation: 'bg-muted-foreground text-background',
};

/** Left edge of a note in the list, by tone. */
export const NOTE_TONE_EDGE: Record<StoryArcNoteTone, string> = {
  worthALook: 'border-l-(--story-arc-worse)',
  passes: 'border-l-(--story-arc-better)',
  forInformation: 'border-l-muted-foreground',
};

/** Hatching for a Scene in which nothing changes. */
export const STILL_SCENE_BACKGROUND =
  'repeating-linear-gradient(45deg, var(--story-arc-still) 0 2px, transparent 2px 5px)';
