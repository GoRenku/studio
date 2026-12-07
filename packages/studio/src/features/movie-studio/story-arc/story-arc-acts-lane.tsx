import type { StoryArcTimelineAct } from '@gorenku/studio-core/client';
import { cn } from '@/lib/utils';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import { percentToX, spanStyle } from './story-arc-scale';

const ACT_NAMES = ['Act I', 'Act II', 'Act III'];
const ACT_NUMERALS = ['I', 'II', 'III'];

/** The three acts as bands along the film. */
export function StoryArcActsLane({ acts, plotWidth }: { acts: readonly StoryArcTimelineAct[]; plotWidth: number }) {
  return (
    <StoryArcLane label={<StoryArcLaneHeading>Acts</StoryArcLaneHeading>} height={30}>
      {acts.map((act, index) => {
        const width = percentToX(act.endPercent - act.startPercent, plotWidth);
        const name = width > 240 ? `${ACT_NAMES[index]} · ${act.title}` : width > 70 ? ACT_NAMES[index] : ACT_NUMERALS[index];
        return (
          <div
            key={act.role}
            className={cn(
              'absolute top-0 flex h-6 items-center overflow-hidden rounded-[5px] border-r-2 border-card px-2 text-[11px] font-bold text-foreground',
              index % 2 === 0 ? 'bg-primary/15' : 'bg-muted/60',
            )}
            style={spanStyle(act.startPercent, act.endPercent)}
          >
            <span className='truncate'>{name}</span>
          </div>
        );
      })}
    </StoryArcLane>
  );
}
