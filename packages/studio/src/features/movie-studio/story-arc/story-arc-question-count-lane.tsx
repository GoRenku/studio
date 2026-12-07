import type { StoryArcTimeline } from '@gorenku/studio-core/client';
import { StoryArcBeatGuides } from './story-arc-beat-guides';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import { pointStyle } from './story-arc-scale';

const HEIGHT = 34;
const SMALLEST_SCALE = 3;

/** A slim strip counting the questions the audience is waiting on, with a red tick where one is never answered. */
export function StoryArcQuestionCountLane({ timeline }: { timeline: StoryArcTimeline }) {
  const scale = Math.max(SMALLEST_SCALE, timeline.peakOpenQuestionCount);
  const y = (count: number) => HEIGHT - (HEIGHT * count) / scale;
  const path = `M0,${y(0)} ${timeline.openQuestionCounts
    .map((step) => `V${y(step.count)} H${step.endPercent}`)
    .join(' ')} V${y(0)} Z`;
  return (
    <StoryArcLane
      height={HEIGHT}
      label={<StoryArcLaneHeading>Open questions</StoryArcLaneHeading>}
    >
      <div className='absolute inset-0 rounded bg-muted/25' />
      <svg
        className='absolute inset-0 h-full w-full overflow-visible'
        viewBox={`0 0 100 ${HEIGHT}`}
        preserveAspectRatio='none'
        role='img'
        aria-label={`Open questions, up to ${timeline.peakOpenQuestionCount} at once`}
      >
        <StoryArcBeatGuides beats={timeline.beats} height={HEIGHT} />
        <path d={path} className='fill-primary/20 stroke-primary' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />
      </svg>
      {timeline.questions.filter((question) => !question.answered).map((question) => (
        <span
          key={question.key}
          aria-hidden='true'
          className='absolute bottom-[-7px] h-0 w-0 -translate-x-1/2 border-x-4 border-b-[6px] border-x-transparent border-b-(--story-arc-worse)'
          style={pointStyle(question.startPercent)}
        />
      ))}
    </StoryArcLane>
  );
}
