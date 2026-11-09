import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';

/** One row of the timeline: a label and what sits on the lane. */
export interface TimelineLane {
  key: string;
  label: string;
  color?: string;
  muted?: boolean;
  selected?: boolean;
  /** A group heading row, or the thin strip a folded group leaves; lanes by default. */
  size?: 'lane' | 'group';
  /** Replaces the label cell, such as a group's fold button. */
  header?: ReactNode;
  content: ReactNode;
}

const ROW_HEIGHT = { lane: 'h-7', group: 'h-6 border-t border-border' } as const;

/** Labels on the left; lanes on the right share one scrub surface and one playhead line. */
export function TimelineLanes({ lanes, playhead, onScrub }: { lanes: TimelineLane[]; playhead: string; onScrub(fraction: number): void }) {
  const scrub = (event: React.PointerEvent<HTMLDivElement>) => {
    const surface = event.currentTarget;
    const seekTo = (clientX: number) => {
      const rect = surface.getBoundingClientRect();
      onScrub(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)));
    };
    surface.setPointerCapture(event.pointerId);
    seekTo(event.clientX);
    const move = (moveEvent: PointerEvent) => seekTo(moveEvent.clientX);
    const up = () => {
      surface.removeEventListener('pointermove', move);
      surface.removeEventListener('pointerup', up);
    };
    surface.addEventListener('pointermove', move);
    surface.addEventListener('pointerup', up);
  };
  return (
    <div className='flex'>
      <div className='w-[150px] shrink-0 border-r border-border'>
        {lanes.map((lane) => (
          <div key={lane.key} className={cn('flex items-center gap-1.5 border-b border-border/60 px-3 text-[11px]', ROW_HEIGHT[lane.size ?? 'lane'], lane.muted ? 'text-muted-foreground' : 'text-foreground', lane.selected && 'bg-primary/10')}>
            {lane.header ?? (
              <>
                {lane.color ? <span className='size-2 shrink-0 rounded-sm' style={{ backgroundColor: lane.color }} /> : null}
                <span className='truncate'>{lane.label}</span>
              </>
            )}
          </div>
        ))}
      </div>
      <div className='relative min-w-0 flex-1 cursor-text select-none' onPointerDown={scrub}>
        {lanes.map((lane) => (
          <div key={lane.key} className={cn('relative border-b border-border/60', ROW_HEIGHT[lane.size ?? 'lane'], lane.selected && 'bg-primary/5')}>{lane.content}</div>
        ))}
        <div className='pointer-events-none absolute inset-y-0 z-10 w-px bg-primary' style={{ left: playhead }} />
      </div>
    </div>
  );
}

/** A clickable mark on a lane; it does not start a scrub. */
export function LaneMark({ at, filled, highlighted, title, onClick }: { at: string; filled: boolean; highlighted: boolean; title: string; onClick(): void }) {
  return (
    <Button
      variant='ghost'
      size='icon'
      title={title}
      aria-label={title}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className='absolute top-1/2 z-20 size-4 -translate-x-1/2 -translate-y-1/2 rounded-none p-0 hover:bg-transparent'
      style={{ left: at }}
    >
      <span className={cn('size-2.5 rotate-45 border', filled ? 'border-primary bg-primary' : 'border-foreground/70 bg-background', highlighted && 'ring-2 ring-primary/50')} />
    </Button>
  );
}

/** A clickable span on a lane, such as a cut or a line. */
export function LaneBlock({ from, width, title, className, style, onClick, children }: {
  from: string;
  width: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <Button
      variant='ghost'
      title={title}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className={cn('absolute inset-y-1 z-20 h-auto justify-start gap-1 overflow-hidden rounded-sm px-1.5 text-[11px] font-normal', className)}
      style={{ left: from, width: `calc(${width} - 2px)`, ...style }}
    >
      {children}
    </Button>
  );
}
