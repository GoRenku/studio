import type { StoryArcTimelineScene } from '@gorenku/studio-core/client';
import { Button } from '@/ui/button';
import { cn } from '@/lib/utils';
import { sceneDisplayLabel } from '../screenplay/scene-label';
import { StoryArcLane, StoryArcLaneHeading } from './story-arc-lane';
import type { StoryArcLookup } from './story-arc-lookup';
import { spanStyle } from './story-arc-scale';
import { STILL_SCENE_BACKGROUND } from './story-arc-tones';

const BRACKET_HEIGHT = 18;
const BLOCK_HEIGHT = 26;

interface StoryArcScenesLaneProps {
  lookup: StoryArcLookup;
  selectedSceneId: string | null;
  onFocusScene: (sceneId: string) => void;
  onOpenScene: (sceneId: string) => void;
}

/** One block per Scene, as wide as its share of the screenplay. */
export function StoryArcScenesLane({ lookup, selectedSceneId, onFocusScene, onOpenScene }: StoryArcScenesLaneProps) {
  const stretches = lookup.timeline.notes.flatMap((note) => note.kind === 'scenesWithoutChange' ? [note] : []);
  return (
    <>
      <StoryArcLane height={BRACKET_HEIGHT} label={<StoryArcLaneHeading>Scenes</StoryArcLaneHeading>}>
        {stretches.map((stretch) => (
          <div
            key={stretch.firstSceneId}
            className='pointer-events-none absolute bottom-0 h-1.5 border-x-[1.5px] border-t-[1.5px] border-(--story-arc-worse)'
            style={spanStyle(stretch.startPercent, stretch.endPercent)}
          >
            <span className={cn('absolute bottom-1.5 whitespace-nowrap px-1 text-[10.5px] font-semibold text-(--story-arc-worse)', stretchLabelPlacement(stretch.startPercent, stretch.endPercent))}>
              nothing changes
            </span>
          </div>
        ))}
      </StoryArcLane>
      <StoryArcLane height={BLOCK_HEIGHT}>
        {lookup.timeline.scenes.map((placed) => (
          <SceneBlock
            key={placed.sceneId}
            placed={placed}
            label={sceneLabel(lookup, placed.sceneId)}
            selected={selectedSceneId === placed.sceneId}
            onFocus={() => onFocusScene(placed.sceneId)}
            onOpen={() => onOpenScene(placed.sceneId)}
          />
        ))}
      </StoryArcLane>
    </>
  );
}

/** Centred over its stretch, but kept inside the film near either end. */
function stretchLabelPlacement(startPercent: number, endPercent: number): string {
  const middle = (startPercent + endPercent) / 2;
  if (middle > 92) return 'right-0';
  if (middle < 8) return 'left-0';
  return 'left-1/2 -translate-x-1/2';
}

function sceneLabel(lookup: StoryArcLookup, sceneId: string): string {
  const scene = lookup.sceneById.get(sceneId);
  return scene ? sceneDisplayLabel(scene) : sceneId;
}

function SceneBlock({
  placed,
  label,
  selected,
  onFocus,
  onOpen,
}: {
  placed: StoryArcTimelineScene;
  label: string;
  selected: boolean;
  onFocus: () => void;
  onOpen: () => void;
}) {
  return (
    <Button
      type='button'
      variant='ghost'
      aria-label={`Open analysis for scene: ${label}`}
      data-scene-state={placed.turns === null ? 'notAnalysed' : placed.turns ? 'turns' : 'still'}
      onFocus={onFocus}
      onClick={onOpen}
      className={cn(
        'absolute top-0 h-full min-w-px rounded-none border-r border-card p-0 opacity-85 hover:opacity-100',
        placed.turns === true && 'bg-(--story-arc-turn) hover:bg-(--story-arc-turn)',
        placed.turns === null && 'bg-muted-foreground/30 hover:bg-muted-foreground/40',
        selected && 'opacity-100 ring-2 ring-primary',
      )}
      style={{
        ...spanStyle(placed.startPercent, placed.startPercent + placed.widthPercent),
        ...(placed.turns === false ? { backgroundImage: STILL_SCENE_BACKGROUND } : {}),
      }}
    />
  );
}
