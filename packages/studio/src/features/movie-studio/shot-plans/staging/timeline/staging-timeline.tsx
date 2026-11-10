import { useMemo, useState } from 'react';
import { AudioLines, ChevronDown, ChevronRight, Pause, Play, SkipBack, StepBack, StepForward } from 'lucide-react';
import { stagingCameraRuns, stagingOnAirSpans, type ShotPlanStaging } from '@gorenku/studio-core/client';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { figureKey, framesToSeconds, stageFigures, stageObjects } from '../scene/staging-entities';
import type { StagePick } from '../scene/stage-world';
import { EDIT_SELECTION, type StagingSelection } from '../staging-selection';
import type { StagingFrameState } from '../scene/staging-evaluation';
import { formatTime } from '../staging-time';
import { removeCoverage } from '../edits/coverage-edits';
import { deleteCut } from '../edits/cut-edits';
import { CameraRunLane } from './camera-run-lane';
import { CutsLane } from './cuts-lane';
import { laneScale } from './lane-pointer';
import { LaneBlock, LaneMark, TimelineLanes, type TimelineLane } from './timeline-lanes';
import { CameraStrip, DialogueStrip, MarkStrip } from './timeline-strips';
import { useTimelineGroups, type TimelineGroupKey } from './use-timeline-groups';
import type { StagingTransport } from './use-staging-transport';

export interface StagingTimelineProps {
  live: StudioResolvedStaging;
  state: StagingFrameState;
  transport: StagingTransport;
  selection: StagingSelection | null;
  onSelect(selection: StagingSelection): void;
  edit(next: ShotPlanStaging, options?: { record?: boolean }): void;
  checkpoint(): void;
}

/**
 * Transport and one shared timeline: the Cameras group, led by the Edit row
 * that stays when the group folds, then Dialogue, and Cast and dressing. Each
 * group folds to a strip.
 */
export function StagingTimeline(props: StagingTimelineProps) {
  const { live, state, transport, selection } = props;
  const { staging } = live;
  const rate = staging.frameRate;
  const last = Math.max(0, staging.frameCount - 1);
  const scale = laneScale(staging.frameCount);
  const { at, span } = scale;
  const groups = useTimelineGroups(selection);
  const [chosenCoverage, setChosenCoverage] = useState<string | null>(null);
  const markedCoverage = coverageForSelection(chosenCoverage, staging, selection);
  const editSelected = selection?.kind === 'edit';
  const cutIndex = cutIndexAt(staging, state.frame);
  const runs = useMemo(() => stagingCameraRuns(staging), [staging]);
  const figures = stageFigures(live);
  const colors = new Map(figures.map((figure) => [figure.key, figure.standIn.color]));
  const isSelected = (pick: StagingSelection) => selection?.kind === pick.kind && selection.key === pick.key;
  const choose = (pick: StagePick, frame: number) => {
    props.onSelect(pick);
    transport.seek(frame);
  };
  const objects = stageObjects(live).filter((object) => object.marks.length > 1);
  const group = (key: TimelineGroupKey, label: string, strip: React.ReactNode, rows: TimelineLane[], pinned: TimelineLane[] = []): TimelineLane[] => {
    const open = groups.open[key];
    const header: TimelineLane = {
      key: `group:${key}`,
      label,
      size: 'group',
      header: (
        <Button variant='ghost' size='sm' aria-expanded={open} onClick={() => groups.toggle(key)}
          className='-ml-1.5 h-5 gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground'>
          {open ? <ChevronDown className='size-3' /> : <ChevronRight className='size-3' />}
          {label}
        </Button>
      ),
      content: open ? null : strip,
    };
    return open ? [header, ...pinned, ...rows] : [header, ...pinned];
  };
  const mark = (id: string, pick: StagePick, frame: number, cue: string | undefined, label: string) => (
    <LaneMark key={id} at={at(frame)} filled={Boolean(cue)} highlighted={isSelected(pick) && frame === transport.frame}
      title={`${label} · ${formatTime(frame, rate)}${cue ? ` · ${cue}` : ''}`} onClick={() => choose(pick, frame)} />
  );

  const lanes: TimelineLane[] = [
    {
      key: 'ruler',
      label: '',
      content: rulerTicks(staging.frameCount, rate).map((tick) => (
        <span key={tick.frame} className='absolute top-0 h-full border-l border-border pl-1 text-[10px] tabular-nums text-muted-foreground' style={{ left: at(tick.frame) }}>
          {tick.label}
        </span>
      )),
    },
    ...group('cameras', 'Cameras', <CameraStrip runs={runs} scale={scale} />, staging.cameras.map((camera): TimelineLane => ({
      key: `camera:${camera.key}`,
      label: camera.label,
      selected: isSelected({ kind: 'camera', key: camera.key }),
      header: (
        <Button variant='ghost' size='sm' className='-mx-1.5 h-6 min-w-0 flex-1 justify-start px-1.5 text-[11px] font-normal'
          onClick={() => props.onSelect({ kind: 'camera', key: camera.key })}>
          <span className='truncate'>{camera.label}</span>
        </Button>
      ),
      content: (
        <CameraRunLane staging={staging} cameraKey={camera.key} runs={runs.filter((run) => run.camera === camera.key)} scale={scale}
          selectedCoverageId={markedCoverage}
          onSelectCamera={() => props.onSelect({ kind: 'camera', key: camera.key })}
          onSelectCoverage={setChosenCoverage}
          onSeek={transport.seek} edit={props.edit} checkpoint={props.checkpoint}
          marks={camera.marks.map((cameraMark) => mark(cameraMark.id, { kind: 'camera', key: camera.key }, cameraMark.frame, cameraMark.cue, camera.label))} />
      ),
    })), [{
      key: 'edit',
      label: 'Edit',
      selected: editSelected,
      header: (
        <Button variant='ghost' size='sm' className='-mx-1.5 h-6 min-w-0 flex-1 justify-start px-1.5 text-[11px] font-semibold'
          onClick={() => props.onSelect(EDIT_SELECTION)}>
          <span className='truncate'>Edit</span>
        </Button>
      ),
      content: (
        <CutsLane staging={staging} scale={scale} playhead={state.frame} selectedCutId={editSelected ? staging.cuts[cutIndex]!.id : null}
          onSelectCut={() => props.onSelect(EDIT_SELECTION)}
          onSeek={transport.seek} edit={props.edit} checkpoint={props.checkpoint} />
      ),
    }]),
    ...group('dialogue', 'Dialogue', <DialogueStrip lines={staging.dialogue} colors={colors} scale={scale} />, [{
      key: 'dialogue',
      label: 'Lines',
      content: staging.dialogue.map((line) => {
        const speaker = figureKey(line.speaker);
        return (
          <LaneBlock key={line.id} from={at(line.startFrame)} width={span(line.startFrame, line.endFrame)} title={line.text}
            onClick={() => choose({ kind: 'figure', key: speaker }, line.startFrame)} className='text-black/80 hover:opacity-90'
            style={{ backgroundColor: colors.get(speaker) ?? '#999999' }}>
            {line.audio ? <AudioLines className='size-3 shrink-0' aria-label='Recorded audio' /> : null}
            <span className='truncate'>{line.text}</span>
          </LaneBlock>
        );
      }),
    }]),
    ...group('cast', 'Cast and dressing', <MarkStrip owners={[...figures.map((figure) => ({ key: figure.key, color: figure.standIn.color, marks: figure.marks })), ...objects]} scale={scale} />, [
    ...figures.map((figure): TimelineLane => {
      const positions = figure.marks.filter((figureMark) => figureMark.position);
      return {
        key: figure.key,
        label: figure.label,
        color: figure.standIn.color,
        selected: isSelected({ kind: 'figure', key: figure.key }),
        content: [
          ...positions.slice(0, -1).flatMap((from, index) => {
            const to = positions[index + 1]!;
            const walks = from.position![0] !== to.position![0] || from.position![1] !== to.position![1];
            return walks ? [(
              <span key={`walk-${from.id}`} className='absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-70'
                style={{ left: at(from.frame), width: span(from.frame, to.frame), backgroundColor: figure.standIn.color }} />
            )] : [];
          }),
          ...figure.marks.map((figureMark) => mark(figureMark.id, { kind: 'figure', key: figure.key }, figureMark.frame, figureMark.cue, figure.label)),
        ],
      };
    }),
    ...objects.map((object): TimelineLane => ({
      key: object.key,
      label: object.label,
      muted: true,
      selected: isSelected({ kind: 'object', key: object.key }),
      content: object.marks.map((objectMark) => mark(objectMark.id, { kind: 'object', key: object.key }, objectMark.frame, objectMark.cue, object.label)),
    })),
    ]),
  ];

  // Delete removes the cut under the playhead when the edit is selected, or the chosen coverage.
  const removeMarked = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if ((event.target as HTMLElement).closest('input, textarea, [role="menu"]')) return;
    if (editSelected && cutIndex > 0) {
      event.preventDefault();
      props.edit(deleteCut(staging, staging.cuts[cutIndex]!.id));
    } else if (markedCoverage) {
      event.preventDefault();
      props.edit(removeCoverage(staging, markedCoverage));
      setChosenCoverage(null);
    }
  };

  return (
    <section aria-label='Timeline' className='flex h-full min-h-0 flex-col bg-background' onKeyDown={removeMarked}>
      <div className='flex items-center gap-1 border-b border-border px-3 py-1.5'>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Go to start' onClick={() => transport.seek(0)}><SkipBack className='size-4' /></Button>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Back one frame' onClick={() => transport.step(-1)}><StepBack className='size-4' /></Button>
        <Button variant='ghost' size='icon' className={cn('size-8', transport.playing && 'text-primary')} aria-label={transport.playing ? 'Pause' : 'Play'} onClick={transport.toggle}>
          {transport.playing ? <Pause className='size-4' /> : <Play className='size-4' />}
        </Button>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Forward one frame' onClick={() => transport.step(1)}><StepForward className='size-4' /></Button>
        <span className='ml-2 text-xs tabular-nums'>{formatTime(transport.frame, rate)}</span>
        <span className='text-xs tabular-nums text-muted-foreground'>· frame {transport.frame} of {staging.frameCount}</span>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <TimelineLanes lanes={lanes} playhead={at(transport.frame)} onScrub={(fraction) => transport.seek(Math.min(last, Math.round(fraction * staging.frameCount)))} />
      </div>
    </section>
  );
}

/** A chosen coverage stretch stays chosen only while its camera is the selection. */
function coverageForSelection(coverageId: string | null, staging: ShotPlanStaging, selection: StagingSelection | null): string | null {
  if (!coverageId || selection?.kind !== 'camera') return null;
  return staging.coverage?.find((entry) => entry.id === coverageId)?.camera === selection.key ? coverageId : null;
}

/** The index of the cut on air at a frame. */
function cutIndexAt(staging: ShotPlanStaging, frame: number): number {
  return Math.max(0, stagingOnAirSpans(staging).findIndex((span) => frame >= span.startFrame && frame < span.endFrame));
}

function rulerTicks(frameCount: number, rate: { numerator: number; denominator: number }) {
  const seconds = framesToSeconds(frameCount, rate);
  const step = seconds > 120 ? 10 : seconds > 40 ? 5 : seconds > 12 ? 2 : 1;
  const ticks: Array<{ frame: number; label: string }> = [];
  for (let second = 0; second < seconds; second += step) {
    ticks.push({ frame: Math.round(second * rate.numerator / rate.denominator), label: `${second}s` });
  }
  return ticks;
}
