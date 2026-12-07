import type { StoryArcTimelineBeat } from '@gorenku/studio-core/client';

/** Faint dashed lines down a lane at each placed beat, inside an SVG drawn in percent. */
export function StoryArcBeatGuides({ beats, height }: { beats: readonly StoryArcTimelineBeat[]; height: number }) {
  return (
    <g aria-hidden='true'>
      {beats.flatMap((beat) => beat.positionPercent === null ? [] : [(
        <line
          key={beat.key}
          x1={beat.positionPercent}
          x2={beat.positionPercent}
          y1={0}
          y2={height}
          stroke={beat.offsetMinutes === 0 ? 'var(--primary)' : 'var(--story-arc-worse)'}
          strokeOpacity={0.3}
          strokeDasharray='2 3'
          vectorEffect='non-scaling-stroke'
        />
      )])}
    </g>
  );
}
