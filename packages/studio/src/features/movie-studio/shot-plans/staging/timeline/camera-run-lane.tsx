import { useRef, useState, type ReactNode } from 'react';
import type { FrameSpan, ShotPlanStaging, StagingCameraRun } from '@gorenku/studio-core/client';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { ContextMenu, ContextMenuTrigger } from '@/ui/context-menu';
import { cameraMoves } from '../edits/camera-move-edits';
import { addCoverage, coverageAt, setRunEdge, slideCoverage } from '../edits/coverage-edits';
import { formatTime } from '../staging-time';
import { CameraRowMenu } from './camera-row-menu';
import { followLanePointer, frameAtPointer, isPrimaryPress, type LaneScale } from './lane-pointer';

export interface CameraRunLaneProps {
  staging: ShotPlanStaging;
  cameraKey: string;
  runs: StagingCameraRun[];
  scale: LaneScale;
  selectedCoverageId: string | null;
  onSelectCamera(): void;
  onSelectCoverage(coverageId: string): void;
  onSeek(frame: number): void;
  edit(next: ShotPlanStaging, options?: { record?: boolean }): void;
  checkpoint(): void;
  /** Camera-move diamonds, drawn over the runs. */
  marks: ReactNode;
}

/**
 * One camera's row: when it films and how it moves. The parts the cuts show
 * are solid, extra coverage is dashed, and a gold line runs through each move.
 * Handles film more or less, and a stretch that stands alone slides when
 * dragged. A plain drag elsewhere scrubs, Option-drag on empty space adds a
 * stretch, and right-click opens the row's menu at that moment.
 */
export function CameraRunLane(props: CameraRunLaneProps) {
  const { staging, scale } = props;
  const lane = useRef<HTMLDivElement>(null);
  const [menuFrame, setMenuFrame] = useState<number | null>(null);
  const camera = staging.cameras.find((entry) => entry.key === props.cameraKey)!;

  // A plain drag scrubs like every other row; Option-drag draws new coverage.
  const press = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isPrimaryPress(event)) return;
    if (!event.altKey) {
      const frame = frameAtPointer(lane.current!, event.clientX, staging.frameCount);
      props.onSeek(frame);
      followLanePointer(event, lane.current!, staging.frameCount, {
        onDrag: (frame) => props.onSeek(frame),
        onClick: () => props.onSelectCamera(),
      });
      return;
    }
    const base = staging;
    let started = false;
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame, startFrame) => {
        if (!started) props.checkpoint();
        started = true;
        props.edit(addCoverage(base, props.cameraKey, { startFrame, endFrame: frame }), { record: false });
      },
      onClick: (frame) => {
        props.onSeek(frame);
        props.onSelectCamera();
      },
    });
  };

  const dragEdge = (event: React.PointerEvent<HTMLDivElement>, run: FrameSpan, edge: 'start' | 'end') => {
    if (!isPrimaryPress(event)) return;
    event.preventDefault();
    const base = staging;
    props.checkpoint();
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame) => props.edit(setRunEdge(base, props.cameraKey, run, edge, edge === 'end' ? frame + 1 : frame), { record: false }),
    });
  };

  const pressRun = (event: React.PointerEvent<HTMLElement>, coverageId: string | null) => {
    if (!isPrimaryPress(event)) return;
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame) => props.onSeek(frame),
      onClick: (frame) => {
        props.onSeek(frame);
        chooseRun(coverageId);
      },
    });
  };

  const slideRun = (event: React.PointerEvent<HTMLElement>, coverageId: string) => {
    if (!isPrimaryPress(event)) return;
    const base = staging;
    let started = false;
    followLanePointer(event, lane.current!, staging.frameCount, {
      onDrag: (frame, startFrame) => {
        if (!started) {
          props.checkpoint();
          chooseRun(coverageId);
        }
        started = true;
        props.edit(slideCoverage(base, coverageId, frame - startFrame), { record: false });
      },
      onClick: (frame) => {
        props.onSeek(frame);
        chooseRun(coverageId);
      },
    });
  };

  const chooseRun = (coverageId: string | null) => {
    props.onSelectCamera();
    if (coverageId) props.onSelectCoverage(coverageId);
  };

  // The menu acts at the moment that was right-clicked, so the playhead goes there first.
  const openMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const frame = frameAtPointer(lane.current!, event.clientX, staging.frameCount);
    props.onSeek(frame);
    props.onSelectCamera();
    setMenuFrame(frame);
  };

  return (
    <ContextMenu onOpenChange={(open) => { if (!open) setMenuFrame(null); }}>
      <ContextMenuTrigger asChild>
        <div ref={lane} className='absolute inset-0' onPointerDown={press} onContextMenu={openMenu}>
          {props.runs.map((run, index) => (
            <div key={index} className='absolute inset-y-1 z-10' style={{ left: scale.at(run.startFrame), width: scale.span(run.startFrame, run.endFrame) }}>
              {run.onAir.map((part) => (
                <div key={`air-${part.startFrame}`} onPointerDown={(event) => pressRun(event, null)}
                  className='absolute inset-y-0 bg-sky-500/35' style={partStyle(run, part)} />
              ))}
              {run.extra.map((part) => {
                const coverage = coverageAt(staging, props.cameraKey, part.startFrame);
                const label = `Extra coverage ${formatTime(part.startFrame, staging.frameRate)} to ${formatTime(part.endFrame, staging.frameRate)}`;
                const slides = coverage !== null && run.onAir.length === 0;
                return (
                  <Button key={`extra-${part.startFrame}`} variant='ghost' aria-label={label} title={label}
                    onPointerDown={(event) => slides && coverage ? slideRun(event, coverage.id) : pressRun(event, coverage?.id ?? null)}
                    className={cn('absolute inset-y-0 h-auto rounded-none border border-dashed border-sky-500 bg-sky-500/10 p-0 hover:bg-sky-500/20',
                      slides && 'cursor-grab active:cursor-grabbing',
                      coverage && props.selectedCoverageId === coverage.id && 'ring-2 ring-primary')}
                    style={partStyle(run, part)} />
                );
              })}
              <div role='separator' aria-label='Film from earlier or later' onPointerDown={(event) => dragEdge(event, run, 'start')}
                className='absolute inset-y-0 left-0 z-20 w-1.5 cursor-ew-resize rounded-l-sm bg-sky-600/70' />
              <div role='separator' aria-label='Film until earlier or later' onPointerDown={(event) => dragEdge(event, run, 'end')}
                className='absolute inset-y-0 right-0 z-20 w-1.5 cursor-ew-resize rounded-r-sm bg-sky-600/70' />
            </div>
          ))}
          {cameraMoves(camera).map((move) => (
            <span key={`move-${move.startFrame}`} aria-hidden className='pointer-events-none absolute top-1/2 z-20 h-0.5 -translate-y-1/2 bg-primary'
              style={{ left: scale.at(move.startFrame), width: scale.span(move.startFrame, move.endFrame) }} />
          ))}
          {props.marks}
        </div>
      </ContextMenuTrigger>
      {menuFrame !== null ? <CameraRowMenu staging={staging} cameraKey={props.cameraKey} frame={menuFrame} edit={props.edit} onSelectCoverage={props.onSelectCoverage} /> : null}
    </ContextMenu>
  );
}

/** A part's place inside its run, in percent of the run. */
function partStyle(run: FrameSpan, part: FrameSpan): React.CSSProperties {
  const length = run.endFrame - run.startFrame;
  return {
    left: `${((part.startFrame - run.startFrame) / length) * 100}%`,
    width: `${((part.endFrame - part.startFrame) / length) * 100}%`,
  };
}
