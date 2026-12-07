import type { StoryArcNote } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { cn } from '@/lib/utils';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import { percentToX, pointStyle } from './story-arc-scale';
import { NOTE_TONE_FILL } from './story-arc-tones';

const ROW_HEIGHT = 22;
const MARKER_GAP_PX = 22;

interface StoryArcNotesLaneProps {
  notes: readonly StoryArcNote[];
  plotWidth: number;
  focusedNoteIndex: number | null;
  onPickNote: (index: number) => void;
}

/** Numbered markers for the notes that have a place on the chart, stacked when they crowd. */
export function StoryArcNotesLane({ notes, plotWidth, focusedNoteIndex, onPickNote }: StoryArcNotesLaneProps) {
  const rowEnds: number[] = [];
  const markers = notes.flatMap((note, index) => {
    if (!note.span) return [];
    const percent = (note.span.startPercent + note.span.endPercent) / 2;
    const x = percentToX(percent, plotWidth);
    let row = 0;
    while (rowEnds[row] !== undefined && x - rowEnds[row]! < MARKER_GAP_PX) row += 1;
    rowEnds[row] = x;
    return [{ note, index, percent, row }];
  });
  return (
    <StoryArcLane label={<StoryArcLaneHeading>Notes</StoryArcLaneHeading>} height={Math.max(rowEnds.length, 1) * ROW_HEIGHT + 4}>
      {markers.map(({ note, index, percent, row }) => (
        <Button
          key={index}
          type='button'
          variant='ghost'
          size='icon'
          aria-label={`Note ${index + 1}`}
          aria-pressed={focusedNoteIndex === index}
          onClick={() => onPickNote(index)}
          className={cn(
            'absolute h-5 w-5 -translate-x-1/2 rounded-full p-0 text-[11px] font-extrabold shadow-xs hover:opacity-90',
            focusedNoteIndex === index ? 'bg-primary text-primary-foreground' : NOTE_TONE_FILL[note.tone],
          )}
          style={{ ...pointStyle(percent), top: row * ROW_HEIGHT }}
        >
          {index + 1}
        </Button>
      ))}
    </StoryArcLane>
  );
}
