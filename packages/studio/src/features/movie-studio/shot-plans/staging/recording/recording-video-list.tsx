import type { ReactNode } from 'react';
import { XIcon } from 'lucide-react';
import {
  formatPrevisSeconds,
  formatPrevisVideoTimes,
  stagingOnAirSpans,
  type FrameSpan,
  type ShotPlanStaging,
} from '@gorenku/studio-core/client';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { recordingVideos } from './recording-videos';
import type { StagingStills } from './staging-stills';
import { StillPicture } from './still-picture';

const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60];
const MAX_TICKS = 6;

/** Seconds at which the ruler is labelled: the smallest step that gives at most six ticks. */
function rulerTicks(seconds: number): number[] {
  const step = RULER_STEPS.find((candidate) => Math.floor(seconds / candidate) + 1 <= MAX_TICKS) ?? RULER_STEPS.at(-1)!;
  return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, index) => index * step);
}

const ROW = 'grid grid-cols-[260px_minmax(0,1fr)_44px_24px] items-center gap-x-3';
const THUMBNAIL = 'h-[27px] w-12';

/** The videos a recording makes, each with its picture and its stretch on the staging's clock. */
export function RecordingVideoList(props: {
  staging: ShotPlanStaging;
  stills: StagingStills | null;
  /** Shown on full-length rows when given. */
  onRemoveFullLength?(cameraKey: string): void;
  disabled: boolean;
}) {
  const { staging } = props;
  const seconds = staging.frameCount * staging.frameRate.denominator / staging.frameRate.numerator;
  const at = (frame: number) => `${(frame / staging.frameCount) * 100}%`;
  const place = (span: FrameSpan) => ({ left: at(span.startFrame), width: at(span.endFrame - span.startFrame) });
  const duration = (span: FrameSpan) => `${formatPrevisSeconds(span.endFrame - span.startFrame, staging.frameRate)} s`;
  const whole = { startFrame: 0, endFrame: staging.frameCount };
  const onAir = stagingOnAirSpans(staging);
  const firstCut = staging.cuts[0];

  const row = (key: string, video: { picture: ReactNode; name: string; detail: string; track: ReactNode; span: FrameSpan; remove?: ReactNode }) => (
    <li key={key} className={cn(ROW, 'border-t border-border/60 py-[7px]')}>
      <div className='flex min-w-0 items-center gap-2.5'>
        {video.picture}
        <div className='flex min-w-0 flex-col'>
          <span className='truncate text-[13px] font-medium'>{video.name}</span>
          <span className='truncate text-[11px] tabular-nums text-muted-foreground'>{video.detail}</span>
        </div>
      </div>
      <div className='relative h-[22px] overflow-hidden rounded-[3px] bg-foreground/5'>{video.track}</div>
      <span className='text-right text-xs tabular-nums'>{duration(video.span)}</span>
      <div>{video.remove}</div>
    </li>
  );

  return (
    <ul className='flex flex-col' aria-label='Videos to record'>
      <li aria-hidden='true' className={ROW}>
        <span />
        <div className='relative h-4 text-[10px] leading-4 tabular-nums text-muted-foreground/80'>
          {rulerTicks(seconds).map((tick) => (
            <span key={tick} className='absolute top-0 border-l border-border/60 pl-[3px]' style={{ left: `${(tick / seconds) * 100}%` }}>{tick}s</span>
          ))}
        </div>
      </li>
      {recordingVideos(staging).map((video) => {
        if (video.kind === 'edit') {
          const cutCameras = new Set(staging.cuts.map((cut) => cut.camera)).size;
          return row('edit', {
            picture: <StillPicture url={firstCut ? props.stills?.cuts.get(firstCut.id) : undefined} className={cn(THUMBNAIL, 'shadow-[3px_-3px_0_-1px_var(--border),6px_-6px_0_-2px_var(--muted)]')} />,
            name: 'Edit',
            detail: `${count(staging.cuts.length, 'cut')} · ${count(cutCameras, 'camera')}`,
            track: onAir.map((span) => (
              <StillPicture key={span.cutId} url={props.stills?.cuts.get(span.cutId)} style={place(span)}
                className='absolute inset-y-0 rounded-none border-r border-panel-bg last:border-r-0' />
            )),
            span: whole,
          });
        }
        const picture = <StillPicture url={props.stills?.cameras.get(video.camera)} className={THUMBNAIL} />;
        const remove = props.onRemoveFullLength ? (
          <Button variant='ghost' size='icon' className='size-6 text-muted-foreground' aria-label='Remove full-length video'
            disabled={props.disabled} onClick={() => props.onRemoveFullLength?.(video.camera)}>
            <XIcon className='size-3.5' />
          </Button>
        ) : null;
        if (video.kind === 'fullLength') {
          return row(`${video.camera}:full`, {
            picture,
            name: video.label,
            detail: video.includesCoverage ? 'Full length · includes its extra coverage' : 'Full length',
            track: <span className='absolute inset-x-0 inset-y-[3px] border-y border-sky-400/55 bg-sky-500/15' />,
            span: whole,
            remove,
          });
        }
        const { run } = video;
        return row(`${video.camera}:${run.startFrame}`, {
          picture,
          name: video.label,
          detail: `Extra coverage · ${formatPrevisVideoTimes(run.startFrame, run.endFrame, staging.frameRate)}`,
          track: (
            <>
              {run.onAir.map((part) => <span key={`air-${part.startFrame}`} className='absolute inset-y-[3px] bg-sky-500/35' style={place(part)} />)}
              {run.extra.map((part) => (
                <span key={`extra-${part.startFrame}`} className='absolute inset-y-[3px] border border-dashed border-sky-500 bg-sky-500/10' style={place(part)} />
              ))}
            </>
          ),
          span: run,
        });
      })}
    </ul>
  );
}

function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}
