import { formatPrevisSeconds, type ShotPlanStaging } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/dialog';
import { Progress } from '@/ui/progress';
import { setCameraFullLength } from '../edits/camera-edits';
import { FullLengthMenu } from './full-length-menu';
import { RecordingVideoList } from './recording-video-list';
import { recordingVideos } from './recording-videos';
import type { StagingRecordingStatus } from './use-staging-recording';
import { useStagingStills } from './use-staging-stills';

export interface RecordDialogProps {
  open: boolean;
  live: StudioResolvedStaging;
  revisionNumber: number;
  status: StagingRecordingStatus;
  /** Saves a staging edit, such as turning a camera's full-length video on. */
  edit(next: ShotPlanStaging): void;
  onRecord(): void;
  onCancel(): void;
  onClose(): void;
  onShowPrevis(): void;
}

/** Lists the videos a recording makes, records them, and links to the new revision. */
export function RecordDialog(props: RecordDialogProps) {
  const { staging } = props.live;
  const { status } = props;
  const busy = status.state === 'recording' || status.state === 'saving';
  const done = status.state === 'done';
  const stills = useStagingStills(props.live, props.open);
  const count = recordingVideos(staging).length;
  const videos = `${count} video${count === 1 ? '' : 's'}`;
  const setFullLength = (cameraKey: string, on: boolean) => props.edit(setCameraFullLength(staging, cameraKey, on));
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && !busy && props.onClose()}>
      <DialogContent className='max-w-[720px] gap-0 p-0' showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{done ? `Revision ${status.report.revision.number} saved` : `Record revision ${props.revisionNumber}`}</DialogTitle>
          <DialogDescription className='text-xs tabular-nums'>
            <span className='font-semibold text-foreground'>{videos}</span>
            {` · ${formatPrevisSeconds(staging.frameCount, staging.frameRate)} s · ${staging.output.width}×${staging.output.height}`}
            {` · ${Math.round(staging.frameRate.numerator / staging.frameRate.denominator)} fps`}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4 px-6 pt-2 pb-5'>
          <RecordingVideoList staging={staging} stills={stills} disabled={busy}
            onRemoveFullLength={done ? undefined : (cameraKey) => setFullLength(cameraKey, false)} />
          {done ? null : <FullLengthMenu staging={staging} stills={stills} disabled={busy} onToggle={setFullLength} />}
          <RecordingStatusNote status={status} videos={videos} revisionNumber={props.revisionNumber} />
        </div>
        <DialogFooter>
          {done ? (
            <>
              <Button variant='outline' onClick={props.onClose}>Close</Button>
              <Button onClick={props.onShowPrevis}>Show in Previs</Button>
            </>
          ) : busy ? (
            <Button variant='outline' onClick={props.onCancel} disabled={status.state === 'saving'}>Cancel</Button>
          ) : (
            <>
              <Button variant='outline' onClick={props.onClose}>Close</Button>
              <Button onClick={props.onRecord}>Record {videos}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Progress while recording and saving, and the error when a recording failed. */
function RecordingStatusNote({ status, videos, revisionNumber }: { status: StagingRecordingStatus; videos: string; revisionNumber: number }) {
  if (status.state === 'recording') {
    return (
      <div className='flex flex-col gap-1.5'>
        <Progress value={(status.frame / status.frameCount) * 100} />
        <p className='text-xs tabular-nums text-muted-foreground'>
          Recording {videos} · frame {status.frame.toLocaleString('en-US')} of {status.frameCount.toLocaleString('en-US')}
        </p>
      </div>
    );
  }
  if (status.state === 'saving') {
    return <p className='text-xs text-muted-foreground'>Saving revision {revisionNumber}…</p>;
  }
  if (status.state === 'failed') {
    return (
      <div role='alert' className='rounded-md border border-destructive/50 px-3 py-2 text-xs text-destructive'>
        <p>{status.message}</p>
        {status.suggestion ? <p className='mt-1 text-muted-foreground'>{status.suggestion}</p> : null}
      </div>
    );
  }
  return null;
}
