import { useRef, useState } from 'react';
import type { ShotPlanStaging, StagingCut } from '@gorenku/studio-core/client';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';
import { cutToCamera, deleteCut, moveCut, renameCut, setCutCamera } from '../edits/cut-edits';
import { formatTime } from '../staging-time';
import { followLanePointer, frameAtPointer, type LaneScale } from './lane-pointer';

export interface CutsLaneProps {
  staging: ShotPlanStaging;
  scale: LaneScale;
  playhead: number;
  selectedCutId: string | null;
  onSelectCut(cut: StagingCut): void;
  onSeek(frame: number): void;
  edit(next: ShotPlanStaging, options?: { record?: boolean }): void;
  checkpoint(): void;
}

/**
 * The Edit row, made of cuts. A click selects the edit and moves the playhead there;
 * Option-click or right-click opens the cut menu; dragging scrubs; dragging
 * the edge between two blocks moves a cut; double-clicking a name renames it.
 */
export function CutsLane(props: CutsLaneProps) {
  const { staging, scale } = props;
  const lane = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ cutId: string; frame: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const cameraLabels = new Map(staging.cameras.map((camera) => [camera.key, camera.label]));

  const press = (event: React.PointerEvent<HTMLButtonElement>, cut: StagingCut) => {
    event.preventDefault();
    // A right press opens the menu on contextmenu; it must not start a scrub on the lanes either.
    event.stopPropagation();
    if (event.button !== 0) return;
    const button = event.currentTarget;
    const wantsMenu = event.altKey;
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame) => props.onSeek(frame),
      onClick: (frame) => {
        props.onSeek(frame);
        props.onSelectCut(cut);
        button.focus();
        if (wantsMenu) setMenu({ cutId: cut.id, frame });
      },
    });
  };

  const openMenu = (event: React.MouseEvent<HTMLButtonElement>, cut: StagingCut) => {
    event.preventDefault();
    const frame = frameAtPointer(lane.current!, event.clientX, staging.frameCount);
    props.onSeek(frame);
    props.onSelectCut(cut);
    setMenu({ cutId: cut.id, frame });
  };

  const dragEdge = (event: React.PointerEvent<HTMLDivElement>, cut: StagingCut) => {
    event.preventDefault();
    const base = staging;
    props.checkpoint();
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame) => props.edit(moveCut(base, cut.id, frame), { record: false }),
    });
  };

  return (
    <div ref={lane} className='absolute inset-0'>
      {staging.cuts.map((cut, index) => {
        const end = staging.cuts[index + 1]?.frame ?? staging.frameCount;
        const onAir = props.playhead >= cut.frame && props.playhead < end;
        const name = cut.label ?? cameraLabels.get(cut.camera) ?? cut.camera;
        const open = menu?.cutId === cut.id;
        return (
          <DropdownMenu key={cut.id} open={open} onOpenChange={(next) => setMenu(next ? { cutId: cut.id, frame: props.playhead } : null)}>
            <DropdownMenuTrigger asChild>
              <Button
                variant='ghost'
                title={name}
                onPointerDown={(event) => press(event, cut)}
                onContextMenu={(event) => openMenu(event, cut)}
                onDoubleClick={() => { setMenu(null); setRenaming(cut.id); }}
                className={cn(
                  'absolute inset-y-1 z-20 h-auto justify-start overflow-hidden rounded-sm px-1.5 text-[11px] font-normal',
                  onAir ? 'border border-red-500/80 bg-red-500/25' : 'border border-border bg-muted/70',
                  props.selectedCutId === cut.id && 'ring-2 ring-primary',
                )}
                style={{ left: scale.at(cut.frame), width: `calc(${scale.span(cut.frame, end)} - 2px)` }}
              >
                <span className='truncate'>{name}</span>
              </Button>
            </DropdownMenuTrigger>
            {open && menu ? <CutMenu {...props} cut={cut} index={index} frame={menu.frame} onRename={() => setRenaming(cut.id)} /> : null}
          </DropdownMenu>
        );
      })}
      {staging.cuts.slice(1).map((cut) => (
        <div key={`edge-${cut.id}`} role='separator' aria-label={`Move the cut at ${formatTime(cut.frame, staging.frameRate)}`}
          onPointerDown={(event) => dragEdge(event, cut)}
          className='absolute inset-y-0 z-30 w-2 -translate-x-1/2 cursor-col-resize hover:bg-primary/40'
          style={{ left: scale.at(cut.frame) }} />
      ))}
      {renaming ? <CutRename {...props} cut={staging.cuts.find((cut) => cut.id === renaming)!} onDone={() => setRenaming(null)} /> : null}
    </div>
  );
}

function CutMenu(props: CutsLaneProps & { cut: StagingCut; index: number; frame: number; onRename(): void }) {
  const { staging, cut, frame } = props;
  return (
    // The menu is portalled, but React still bubbles its events to the lanes; keep presses from scrubbing.
    <DropdownMenuContent align='start' className='min-w-48' onPointerDown={(event) => event.stopPropagation()}>
      <DropdownMenuLabel className='text-[11px] text-muted-foreground'>Cut here at {formatTime(frame, staging.frameRate)} to</DropdownMenuLabel>
      {staging.cameras.map((camera) => (
        <DropdownMenuItem key={camera.key} disabled={frame === cut.frame} onSelect={() => props.edit(cutToCamera(staging, camera.key, frame))}>
          {camera.label}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>Change camera</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {staging.cameras.map((camera) => (
            <DropdownMenuItem key={camera.key} disabled={camera.key === cut.camera} onSelect={() => props.edit(setCutCamera(staging, cut.id, camera.key))}>
              {camera.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem onSelect={props.onRename}>Rename</DropdownMenuItem>
      <DropdownMenuItem disabled={props.index === 0} onSelect={() => props.edit(deleteCut(staging, cut.id))}>Delete cut</DropdownMenuItem>
    </DropdownMenuContent>
  );
}

function CutRename(props: CutsLaneProps & { cut: StagingCut; onDone(): void }) {
  const { staging, cut, scale } = props;
  const index = staging.cuts.indexOf(cut);
  const end = staging.cuts[index + 1]?.frame ?? staging.frameCount;
  const cameraLabel = staging.cameras.find((camera) => camera.key === cut.camera)?.label ?? '';
  const finished = useRef(false);
  const finish = (value: string | null) => {
    if (finished.current) return;
    finished.current = true;
    if (value !== null && value.trim() !== (cut.label ?? cameraLabel)) props.edit(renameCut(staging, cut.id, value));
    props.onDone();
  };
  return (
    <Input
      autoFocus
      aria-label='Cut name'
      defaultValue={cut.label ?? cameraLabel}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finish(event.currentTarget.value);
        if (event.key === 'Escape') finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
      className='absolute inset-y-0.5 z-40 h-auto min-w-32 px-1.5 text-[11px]'
      style={{ left: scale.at(cut.frame), width: `max(8rem, calc(${scale.span(cut.frame, end)} - 2px))` }}
    />
  );
}
