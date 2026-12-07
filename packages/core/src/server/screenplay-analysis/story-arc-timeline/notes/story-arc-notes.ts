import type { StoryArcNote } from '../../../../client/screenplay-analysis/story-arc-timeline.js';
import { actNotes } from './act-notes.js';
import { beatNotes } from './beat-notes.js';
import type { StoryArcNoteContext, StoryArcNoteFinder } from './note-context.js';
import { orderStoryArcNotes } from './note-order.js';
import { questionNotes } from './question-notes.js';
import { sceneTurnNotes } from './scene-turn-notes.js';
import { storyLineNotes } from './story-line-notes.js';

const NOTE_FINDERS: readonly StoryArcNoteFinder[] = [
  actNotes,
  beatNotes,
  storyLineNotes,
  questionNotes,
  sceneTurnNotes,
];

/** The places on the Story Arc worth a look, and the checks it passes, in display order. */
export function findStoryArcNotes(context: StoryArcNoteContext): StoryArcNote[] {
  return orderStoryArcNotes(NOTE_FINDERS.flatMap((find) => find(context)));
}
