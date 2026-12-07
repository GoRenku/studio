import { Button } from '@/ui/button';
import { cn } from '@/lib/utils';
import type { StoryArcLookup } from './story-arc-lookup';
import { storyArcNoteCopy } from './story-arc-note-copy';
import { NOTE_TONE_EDGE, NOTE_TONE_FILL } from './story-arc-tones';

interface StoryArcNotesListProps {
  lookup: StoryArcLookup;
  focusedNoteIndex: number | null;
  onPickNote: (index: number) => void;
}

/** "Places worth a look": every note, numbered as on the chart. */
export function StoryArcNotesList({ lookup, focusedNoteIndex, onPickNote }: StoryArcNotesListProps) {
  return (
    <section className='mt-10'>
      <h4 className='text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground'>Places worth a look</h4>
      <ol className='mt-3 space-y-2'>
        {lookup.timeline.notes.map((note, index) => {
          const copy = storyArcNoteCopy(note, lookup);
          return (
            <li key={index}>
              <Button
                type='button'
                variant='ghost'
                aria-pressed={focusedNoteIndex === index}
                onClick={() => onPickNote(index)}
                className={cn(
                  'grid h-auto w-full grid-cols-[24px_88px_minmax(0,1fr)] items-start gap-2.5 whitespace-normal rounded-lg border border-l-4 border-border/50 bg-background/40 px-3 py-2.5 text-left text-[13.5px] font-normal leading-snug text-foreground hover:bg-primary/10',
                  NOTE_TONE_EDGE[note.tone],
                  focusedNoteIndex === index && 'bg-primary/15',
                )}
              >
                <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-extrabold', NOTE_TONE_FILL[note.tone])}>
                  {index + 1}
                </span>
                <span className='pt-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground'>{copy.tag}</span>
                <span>{copy.text}</span>
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
