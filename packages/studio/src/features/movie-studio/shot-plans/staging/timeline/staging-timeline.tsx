import { AudioLines, Pause, Play, SkipBack, StepBack, StepForward } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { figureKey, framesToSeconds, stageFigures, stageObjects } from '../scene/staging-entities';
import type { StagePick } from '../scene/stage-world';
import type { StagingFrameState } from '../scene/staging-evaluation';
import { formatTime } from '../staging-time';
import { LaneBlock, LaneMark, TimelineLanes, type TimelineLane } from './timeline-lanes';
import type { StagingTransport } from './use-staging-transport';

export type MonitorSource = 'cuts' | 'selected';

export interface StagingTimelineProps {
  live: StudioResolvedStaging;
  state: StagingFrameState;
  transport: StagingTransport;
  selection: StagePick | null;
  monitorSource: MonitorSource;
  onMonitorSource(source: MonitorSource): void;
  onSelect(pick: StagePick): void;
}

/** Transport and one shared timeline of cuts, camera moves, lines, figures and moving objects. */
export function StagingTimeline(props: StagingTimelineProps) {
  const { live, state, transport, selection } = props;
  const { staging } = live;
  const rate = staging.frameRate;
  const last = Math.max(1, staging.frameCount - 1);
  const at = (frame: number) => `${(frame / last) * 100}%`;
  const span = (from: number, to: number) => `${((to - from) / last) * 100}%`;
  const figures = stageFigures(live);
  const colors = new Map(figures.map((figure) => [figure.key, figure.standIn.color]));
  const cameraLabels = new Map(staging.cameras.map((camera) => [camera.key, camera.label]));
  const isSelected = (pick: StagePick) => selection?.kind === pick.kind && selection.key === pick.key;
  const choose = (pick: StagePick, frame: number) => {
    props.onSelect(pick);
    transport.seek(frame);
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
    {
      key: 'cuts',
      label: 'Cuts',
      content: staging.cuts.map((cut, index) => {
        const end = staging.cuts[index + 1]?.frame ?? staging.frameCount;
        const onAir = state.frame >= cut.frame && state.frame < end;
        return (
          <LaneBlock key={cut.id} from={at(cut.frame)} width={span(cut.frame, end)} onClick={() => choose({ kind: 'camera', key: cut.camera }, cut.frame)}
            className={onAir ? 'border border-red-500/80 bg-red-500/25' : 'border border-border bg-muted/70'}>
            <span className='truncate'>{cut.label ?? cameraLabels.get(cut.camera)}</span>
          </LaneBlock>
        );
      }),
    },
    ...staging.cameras.filter((camera) => camera.marks.length > 0).map((camera): TimelineLane => ({
      key: `camera:${camera.key}`,
      label: camera.label,
      muted: true,
      selected: isSelected({ kind: 'camera', key: camera.key }),
      content: [
        ...camera.marks.slice(0, -1).map((cameraMark, index) => (
          <span key={`move-${cameraMark.id}`} className='absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-sky-400/60'
            style={{ left: at(cameraMark.frame), width: span(cameraMark.frame, camera.marks[index + 1]!.frame) }} />
        )),
        ...camera.marks.map((cameraMark) => mark(cameraMark.id, { kind: 'camera', key: camera.key }, cameraMark.frame, cameraMark.cue, camera.label)),
      ],
    })),
    {
      key: 'dialogue',
      label: 'Dialogue',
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
    },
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
    ...stageObjects(live).filter((object) => object.marks.length > 1).map((object): TimelineLane => ({
      key: object.key,
      label: object.label,
      muted: true,
      selected: isSelected({ kind: 'object', key: object.key }),
      content: object.marks.map((objectMark) => mark(objectMark.id, { kind: 'object', key: object.key }, objectMark.frame, objectMark.cue, object.label)),
    })),
  ];

  return (
    <section aria-label='Timeline' className='flex h-full min-h-0 flex-col bg-background'>
      <div className='flex items-center gap-1 border-b border-border px-3 py-1.5'>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Go to start' onClick={() => transport.seek(0)}><SkipBack className='size-4' /></Button>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Back one frame' onClick={() => transport.step(-1)}><StepBack className='size-4' /></Button>
        <Button variant='ghost' size='icon' className={cn('size-8', transport.playing && 'text-primary')} aria-label={transport.playing ? 'Pause' : 'Play'} onClick={transport.toggle}>
          {transport.playing ? <Pause className='size-4' /> : <Play className='size-4' />}
        </Button>
        <Button variant='ghost' size='icon' className='size-8' aria-label='Forward one frame' onClick={() => transport.step(1)}><StepForward className='size-4' /></Button>
        <span className='ml-2 text-xs tabular-nums'>{formatTime(transport.frame, rate)}</span>
        <span className='text-xs tabular-nums text-muted-foreground'>· frame {transport.frame} of {staging.frameCount}</span>
        <div className='ml-auto flex items-center gap-2 text-[11px] text-muted-foreground'>
          Camera window follows
          <ToggleGroup type='single' value={props.monitorSource} onValueChange={(value) => value && props.onMonitorSource(value as MonitorSource)}>
            <ToggleGroupItem value='cuts' className='h-7'>Cuts</ToggleGroupItem>
            <ToggleGroupItem value='selected' className='h-7'>Selected camera</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <TimelineLanes lanes={lanes} playhead={at(transport.frame)} onScrub={(fraction) => transport.seek(fraction * last)} />
      </div>
    </section>
  );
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
