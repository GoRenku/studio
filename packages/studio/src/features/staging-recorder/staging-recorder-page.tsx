import { useEffect, useRef, useState } from 'react';
import { STAGING_RECORDER_STATUS_GLOBAL, type StagingRecorderStatus } from '@gorenku/studio-core/client';
import { Progress } from '@/ui/progress';
import { recordSavedStaging } from '@/features/movie-studio/shot-plans/staging/recording/use-staging-recording';

/**
 * Records one staging without the Studio app around it. The agent opens this
 * page in a background browser and reads the status it publishes on `window`.
 */
export function StagingRecorderPage({ projectName, shotPlanId }: { projectName: string; shotPlanId: string }) {
  const [status, setStatus] = useState<StagingRecorderStatus | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const publish = (next: StagingRecorderStatus) => {
      (window as unknown as Record<string, unknown>)[STAGING_RECORDER_STATUS_GLOBAL] = next;
      setStatus(next);
    };
    publish({ state: 'recording', frame: 0, frameCount: 0 });
    void recordSavedStaging({
      projectName,
      shotPlanId,
      onStatus: (next) => {
        if (next.state === 'recording') publish({ state: 'recording', frame: next.frame, frameCount: next.frameCount });
      },
    }).then((result) => {
      if (result.state === 'done') {
        publish({ state: 'done', report: result.report });
      } else if (result.state === 'failed') {
        publish({ state: 'failed', error: { code: result.code, message: result.message, ...(result.suggestion ? { suggestion: result.suggestion } : {}) } });
      } else {
        publish({ state: 'failed', error: { code: 'STUDIO_STAGING_RECORDING_FAILED', message: 'The recording stopped before it finished.' } });
      }
    });
  }, [projectName, shotPlanId]);

  return (
    <main className='flex min-h-screen items-center justify-center bg-background p-8 text-foreground'>
      <section className='flex w-full max-w-md flex-col gap-3'>
        <h1 className='text-base font-semibold'>Recording staging</h1>
        {status?.state === 'recording' ? (
          <>
            <Progress value={status.frameCount ? (status.frame / status.frameCount) * 100 : 0} />
            <p className='text-sm tabular-nums text-muted-foreground'>
              {status.frameCount ? `Frame ${status.frame} of ${status.frameCount}` : 'Loading the staging…'}
            </p>
          </>
        ) : null}
        {status?.state === 'done' ? <p className='text-sm'>Saved as Previs revision {status.report.revision.number}.</p> : null}
        {status?.state === 'failed' ? <p role='alert' className='text-sm text-destructive'>{status.error.message}</p> : null}
      </section>
    </main>
  );
}
