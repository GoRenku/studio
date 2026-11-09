import { formatPrevisSeconds, formatPrevisVideoTimes, stagingCoverageSpans } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { Progress } from '@/ui/progress';
import { formatTime } from '../staging-time';
import type { StagingRecordingStatus } from './use-staging-recording';

export interface RecordDialogProps {
  open: boolean;
  live: StudioResolvedStaging;
  revisionNumber: number;
  status: StagingRecordingStatus;
  onRecord(): void;
  onCancel(): void;
  onClose(): void;
  onShowPrevis(): void;
}

/** Shows what a recording will contain, records it, and links to the new revision. */
export function RecordDialog(props: RecordDialogProps) {
  const { staging } = props.live;
  const { status } = props;
  const busy = status.state === 'recording' || status.state === 'saving';
  const markCues = [...staging.cast, ...staging.extras, ...staging.props, ...staging.dressing, ...staging.cameras]
    .reduce((total, owner) => total + owner.marks.filter((mark) => mark.cue).length, 0);
  const descriptionPreview = staging.description.trim().split('\n').filter((line) => line.trim()).slice(0, 3);
  const cameraLabels = new Map(staging.cameras.map((camera) => [camera.key, camera.label]));
  const videos = [
    { key: 'edit', label: 'Edit', times: `${formatPrevisSeconds(staging.frameCount, staging.frameRate)} s` },
    ...stagingCoverageSpans(staging).map((span) => ({
      key: `${span.camera}:${span.startFrame}`,
      label: cameraLabels.get(span.camera) ?? span.camera,
      times: formatPrevisVideoTimes(span.startFrame, span.endFrame, staging.frameRate),
    })),
  ];
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && !busy && props.onClose()}>
      <DialogContent className='max-w-lg'>
        <DialogHeader>
          <DialogTitle>{status.state === 'done' ? `Previs revision ${status.report.revision.number} saved` : `Record revision ${props.revisionNumber}`}</DialogTitle>
          <DialogDescription>
            {status.state === 'done'
              ? 'The Previs tab shows the new revision with its description and direction cues.'
              : 'Every frame is rendered in order through the cut cameras, and each stretch of extra coverage through its own camera, then saved as one Previs revision.'}
          </DialogDescription>
        </DialogHeader>
        {status.state === 'done' ? null : (
          <dl className='grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm'>
            <dt className='text-muted-foreground'>Length</dt>
            <dd className='tabular-nums'>{formatTime(staging.frameCount, staging.frameRate)} · {staging.frameCount} frames</dd>
            <dt className='text-muted-foreground'>Video</dt>
            <dd>{staging.output.width}×{staging.output.height}, silent</dd>
            <dt className='text-muted-foreground'>Videos</dt>
            <dd className='flex flex-col gap-0.5'>
              {videos.map((video) => <span key={video.key}>{video.label} · <span className='tabular-nums text-muted-foreground'>{video.times}</span></span>)}
            </dd>
            <dt className='text-muted-foreground'>Camera views</dt>
            <dd>{staging.cuts.length}</dd>
            <dt className='text-muted-foreground'>Direction cues</dt>
            <dd>{markCues} mark notes · {staging.dialogue.length} lines</dd>
            <dt className='text-muted-foreground'>Description</dt>
            <dd className='text-xs text-muted-foreground'>
              {descriptionPreview.length > 0 ? descriptionPreview.map((line, index) => <p key={index} className='truncate'>{line}</p>) : 'No description yet.'}
            </dd>
          </dl>
        )}
        {status.state === 'done' ? null : (
          <p className='rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground'>
            The revision keeps an exact copy of this staging, including the shared set and stand-ins as they are now.
          </p>
        )}
        {status.state === 'recording' ? (
          <div className='flex flex-col gap-1.5'>
            <Progress value={(status.frame / status.frameCount) * 100} />
            <p className='text-xs tabular-nums text-muted-foreground'>
              Recording {videos.length === 1 ? 'the cut' : `${videos.length} videos`} · frame {status.frame} of {status.frameCount}
            </p>
          </div>
        ) : null}
        {status.state === 'saving' ? <p className='text-xs text-muted-foreground'>Saving the revision…</p> : null}
        {status.state === 'failed' ? (
          <div role='alert' className='rounded-md border border-destructive/50 px-3 py-2 text-xs text-destructive'>
            <p>{status.message}</p>
            {status.suggestion ? <p className='mt-1 text-muted-foreground'>{status.suggestion}</p> : null}
          </div>
        ) : null}
        <DialogFooter>
          {status.state === 'done' ? (
            <>
              <Button variant='outline' onClick={props.onClose}>Close</Button>
              <Button onClick={props.onShowPrevis}>Show in Previs</Button>
            </>
          ) : busy ? (
            <Button variant='outline' onClick={props.onCancel} disabled={status.state === 'saving'}>Cancel</Button>
          ) : (
            <>
              <Button variant='outline' onClick={props.onClose}>Close</Button>
              <Button onClick={props.onRecord}>Record revision {props.revisionNumber}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
