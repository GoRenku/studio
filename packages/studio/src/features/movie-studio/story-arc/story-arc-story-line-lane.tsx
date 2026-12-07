import {
  STORY_LINE_LEVELS,
  type StoryArcTimeline,
  type StoryLineLevel,
} from '@gorenku/studio-core/client';
import { StoryArcBeatGuides } from './story-arc-beat-guides';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import { STORY_LINE_LEVEL_LABELS } from './story-structure-labels';

const LEVEL_HEIGHT = 40;
const HEADING_HEIGHT = 24;
const HEIGHT = LEVEL_HEIGHT * STORY_LINE_LEVELS.length;

const levelY = (level: StoryLineLevel) => STORY_LINE_LEVELS.indexOf(level) * LEVEL_HEIGHT + LEVEL_HEIGHT / 2;

interface StoryLineMove {
  sceneId: string;
  startPercent: number;
  endPercent: number;
  from: StoryLineLevel;
  to: StoryLineLevel;
}

/** The main character's story line: four levels, moving only across the Scene that changes it. */
export function StoryArcStoryLineLane({ timeline }: { timeline: StoryArcTimeline }) {
  const { storyLine } = timeline;
  const { path, moves } = storyLinePath(timeline);
  return (
    <div>
      <StoryArcLane height={HEADING_HEIGHT} label={<StoryArcLaneHeading>Story line</StoryArcLaneHeading>}>
        <span className='block pt-0.5 text-[11px] text-muted-foreground'>
          <span className='font-semibold text-foreground'>{storyLine.castMemberName ?? 'A removed cast member'}</span>
          {' · '}
          {storyLine.centralValue}
        </span>
      </StoryArcLane>
      <StoryArcLane height={HEIGHT} label={<LevelLabels levelNames={storyLine.levelNames} />}>
        <svg
          className='absolute inset-0 h-full w-full overflow-visible'
          viewBox={`0 0 100 ${HEIGHT}`}
          preserveAspectRatio='none'
          role='img'
          aria-label={`Story line for ${storyLine.centralValue}`}
        >
          {STORY_LINE_LEVELS.map((level) => (
            <line key={level} x1={0} x2={100} y1={levelY(level)} y2={levelY(level)} className='stroke-border/50' vectorEffect='non-scaling-stroke' />
          ))}
          <StoryArcBeatGuides beats={timeline.beats} height={HEIGHT} />
          <path d={path} fill='none' className='stroke-primary' strokeWidth={3} strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
          {moves.map((move) => (
            <line
              key={move.sceneId}
              x1={move.startPercent}
              x2={move.endPercent}
              y1={levelY(move.from)}
              y2={levelY(move.to)}
              stroke={STORY_LINE_LEVELS.indexOf(move.to) < STORY_LINE_LEVELS.indexOf(move.from)
                ? 'var(--story-arc-better)'
                : 'var(--story-arc-worse)'}
              strokeWidth={3.5}
              strokeLinecap='round'
              vectorEffect='non-scaling-stroke'
            />
          ))}
        </svg>
      </StoryArcLane>
    </div>
  );
}

function LevelLabels({ levelNames }: { levelNames: Record<StoryLineLevel, string> }) {
  return (
    <>
      {STORY_LINE_LEVELS.map((level) => (
        <span key={level} className='absolute right-3 -translate-y-1/2 leading-tight' style={{ top: levelY(level) }}>
          <span className='block font-bold text-foreground'>{STORY_LINE_LEVEL_LABELS[level]}</span>
          <span className='block max-w-[150px] truncate text-[10px]'>{levelNames[level]}</span>
        </span>
      ))}
    </>
  );
}

/** Holds level across each Scene, and ramps across a Scene that moves it. */
function storyLinePath(timeline: StoryArcTimeline): { path: string; moves: StoryLineMove[] } {
  let level = timeline.storyLine.startLevel;
  let path = `M0,${levelY(level)}`;
  const moves: StoryLineMove[] = [];
  for (const scene of timeline.scenes) {
    const endPercent = scene.startPercent + scene.widthPercent;
    if (scene.storyLineLevel !== level) {
      path += ` L${scene.startPercent},${levelY(level)} L${endPercent},${levelY(scene.storyLineLevel)}`;
      moves.push({ sceneId: scene.sceneId, startPercent: scene.startPercent, endPercent, from: level, to: scene.storyLineLevel });
    } else {
      path += ` L${endPercent},${levelY(level)}`;
    }
    level = scene.storyLineLevel;
  }
  return { path, moves };
}
