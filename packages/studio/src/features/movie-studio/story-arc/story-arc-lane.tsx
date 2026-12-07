import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { STORY_ARC_LABEL_WIDTH_PX } from './story-arc-scale';

interface StoryArcLaneProps {
  label?: ReactNode;
  /** Height of the plot cell in pixels. */
  height: number;
  className?: string;
  children: ReactNode;
}

/** One row of the Story Arc: a label column and a plot cell spanning the film. */
export function StoryArcLane({ label, height, className, children }: StoryArcLaneProps) {
  return (
    <div className={cn('flex', className)}>
      <div
        className='relative shrink-0 pr-3 text-right text-[11px] leading-tight text-muted-foreground'
        style={{ width: STORY_ARC_LABEL_WIDTH_PX, height }}
      >
        {label}
      </div>
      <div className='relative min-w-0 flex-1' style={{ height }}>
        {children}
      </div>
    </div>
  );
}

export function StoryArcLaneHeading({ children }: { children: ReactNode }) {
  return (
    <span className='block pt-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground'>
      {children}
    </span>
  );
}
