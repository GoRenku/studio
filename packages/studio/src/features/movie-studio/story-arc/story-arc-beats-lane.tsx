import type { ScreenplayAnalysisBeatRole, StoryArcTimelineBeat } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { cn } from '@/lib/utils';
import { formatShortMinutes } from './story-arc-format';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import { estimatedTextWidth, percentToX, pointStyle, spanStyle } from './story-arc-scale';
import { DEFAULT_BEAT_LABELS } from './story-structure-labels';

const ROW_HEIGHT = 24;
const HEADING_HEIGHT = 20;
const LABEL_GAP_PX = 8;

interface StoryArcBeatsLaneProps {
  beats: readonly StoryArcTimelineBeat[];
  plotWidth: number;
  focusedBeat: ScreenplayAnalysisBeatRole | null;
  onPickBeat: (key: ScreenplayAnalysisBeatRole) => void;
}

/** One row per beat: its usual range, where the analysis put it, and how far off it is. */
export function StoryArcBeatsLane({ beats, plotWidth, focusedBeat, onPickBeat }: StoryArcBeatsLaneProps) {
  return (
    <div>
      <StoryArcLane label={<StoryArcLaneHeading>Beats</StoryArcLaneHeading>} height={HEADING_HEIGHT}>
        {null}
      </StoryArcLane>
      {beats.map((beat) => (
        <StoryArcLane
          key={beat.key}
          height={ROW_HEIGHT}
          label={<span className='font-semibold leading-[24px] text-foreground'>{DEFAULT_BEAT_LABELS[beat.key]}</span>}
        >
          <BeatRow beat={beat} plotWidth={plotWidth} focused={focusedBeat === beat.key} onPick={() => onPickBeat(beat.key)} />
        </StoryArcLane>
      ))}
    </div>
  );
}

function BeatRow({
  beat,
  plotWidth,
  focused,
  onPick,
}: {
  beat: StoryArcTimelineBeat;
  plotWidth: number;
  focused: boolean;
  onPick: () => void;
}) {
  const { usualRange, positionPercent, offsetMinutes } = beat;
  const outside = offsetMinutes !== 0;
  return (
    <>
      <Button
        type='button'
        variant='ghost'
        data-beat-key={beat.key}
        aria-label={`${DEFAULT_BEAT_LABELS[beat.key]} details`}
        aria-pressed={focused}
        onClick={onPick}
        className={cn('absolute inset-0 h-full w-full rounded-none p-0 hover:bg-primary/10', focused && 'bg-primary/15')}
      />
      <div className='pointer-events-none absolute inset-x-0 top-1/2 h-px bg-border/50' />
      <div
        className='pointer-events-none absolute top-[5px] bottom-[5px] rounded-[3px] border border-primary/40 bg-primary/15'
        style={spanStyle(usualRange.startPercent, usualRange.endPercent)}
      />
      {positionPercent === null ? null : (
        <>
          {outside ? (
            <div
              className='pointer-events-none absolute top-1/2 h-0.5 -translate-y-1/2 bg-(--story-arc-worse)'
              style={offsetMinutes > 0
                ? spanStyle(usualRange.endPercent, positionPercent)
                : spanStyle(positionPercent, usualRange.startPercent)}
            />
          ) : null}
          <span
            className={cn(
              'pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-card',
              outside ? 'bg-(--story-arc-worse)' : 'bg-primary',
            )}
            style={pointStyle(positionPercent)}
          />
          {outside ? <BeatOffsetLabel beat={beat} positionPercent={positionPercent} plotWidth={plotWidth} /> : null}
        </>
      )}
    </>
  );
}

/** "27 min late", placed beside the dot on whichever side has room. */
function BeatOffsetLabel({
  beat,
  positionPercent,
  plotWidth,
}: {
  beat: StoryArcTimelineBeat;
  positionPercent: number;
  plotWidth: number;
}) {
  const { usualRange, offsetMinutes } = beat;
  const text = `${formatShortMinutes(Math.abs(offsetMinutes))} ${offsetMinutes > 0 ? 'late' : 'early'}`;
  const left = beatLabelLeft({
    width: estimatedTextWidth(text, 10.5),
    dot: percentToX(positionPercent, plotWidth),
    rangeStart: percentToX(usualRange.startPercent, plotWidth),
    rangeEnd: percentToX(usualRange.endPercent, plotWidth),
    offsetMinutes,
    plotWidth,
  });
  return (
    <span
      className='pointer-events-none absolute top-0 whitespace-nowrap text-[10.5px] font-semibold leading-[24px] text-(--story-arc-worse)'
      style={{ left: Math.max(left, 0) }}
    >
      {text}
    </span>
  );
}

/** Late: after the dot, else before the range. Early: before the dot, else after the range. */
function beatLabelLeft({ width, dot, rangeStart, rangeEnd, offsetMinutes, plotWidth }: {
  width: number;
  dot: number;
  rangeStart: number;
  rangeEnd: number;
  offsetMinutes: number;
  plotWidth: number;
}): number {
  if (offsetMinutes < 0) {
    const before = dot - LABEL_GAP_PX - width;
    return before >= 0 ? before : rangeEnd + LABEL_GAP_PX;
  }
  const after = dot + LABEL_GAP_PX;
  if (after + width <= plotWidth) return after;
  return rangeStart - LABEL_GAP_PX - width;
}
