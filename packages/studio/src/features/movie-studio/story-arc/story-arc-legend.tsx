import type { CSSProperties } from 'react';
import { Button } from '@/ui/button';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/ui/hover-card';
import { NOTE_TONE_FILL, STILL_SCENE_BACKGROUND } from './story-arc-tones';

const ITEMS: Array<{ label: string; className: string; style?: CSSProperties }> = [
  { label: 'usual range for a beat', className: 'border border-primary bg-primary/20' },
  { label: 'beat outside it', className: 'w-2.5 rounded-full bg-(--story-arc-worse)' },
  { label: 'story line gets better', className: 'bg-(--story-arc-better)' },
  { label: 'gets worse', className: 'bg-(--story-arc-worse)' },
  { label: 'open questions', className: 'border border-primary bg-primary/20' },
  { label: 'scene where something changes', className: 'bg-(--story-arc-turn)' },
  { label: 'nothing changes', className: 'border border-border', style: { backgroundImage: STILL_SCENE_BACKGROUND } },
  { label: 'added after the analysis', className: 'bg-muted-foreground/30' },
  { label: 'note worth a look', className: `w-2.5 rounded-full ${NOTE_TONE_FILL.worthALook}` },
  { label: 'note that passes a common check', className: `w-2.5 rounded-full ${NOTE_TONE_FILL.passes}` },
  { label: 'note for information', className: `w-2.5 rounded-full ${NOTE_TONE_FILL.forInformation}` },
];

/** The chart key, kept out of the way until asked for. */
export function StoryArcLegend() {
  return (
    <HoverCard openDelay={100} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Button type='button' variant='ghost' size='sm' className='h-7 px-2.5 text-[12px] text-muted-foreground'>
          Key
        </Button>
      </HoverCardTrigger>
      <HoverCardContent align='end' className='w-72 p-3'>
        <ul className='space-y-1.5 text-[12px] text-muted-foreground' aria-label='Chart key'>
          {ITEMS.map((item) => (
            <li key={item.label} className='flex items-center gap-2'>
              <span aria-hidden='true' className={`inline-block h-2.5 w-4 shrink-0 rounded-[2px] ${item.className}`} style={item.style} />
              {item.label}
            </li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  );
}
