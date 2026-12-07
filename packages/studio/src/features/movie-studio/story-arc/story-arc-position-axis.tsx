import { cn } from '@/lib/utils';
import { minuteAt } from './story-arc-format';
import { StoryArcLane } from './story-arc-lane';
import { pointStyle } from './story-arc-scale';

const TICKS = Array.from({ length: 11 }, (_, index) => index * 10);

/** Percent of the film along the bottom, with the estimated minute under each tick. */
export function StoryArcPositionAxis({ estimatedMinutes }: { estimatedMinutes: number }) {
  return (
    <StoryArcLane height={36} className='mt-1.5'>
      {TICKS.map((percent) => (
        <div
          key={percent}
          className={cn(
            'absolute top-0 flex flex-col whitespace-nowrap',
            percent === 0 ? 'items-start' : percent === 100 ? 'items-end -translate-x-full' : 'items-center -translate-x-1/2',
          )}
          style={pointStyle(percent)}
        >
          <span className='h-1 w-px bg-muted-foreground' />
          <span className='text-[11px] text-muted-foreground'>{percent}%</span>
          <span className='text-[10px] text-muted-foreground/60'>{minuteAt(percent, estimatedMinutes)} min</span>
        </div>
      ))}
    </StoryArcLane>
  );
}
