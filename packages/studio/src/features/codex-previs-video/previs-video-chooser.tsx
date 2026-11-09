import { Check } from 'lucide-react';
import type { PrevisVideoCandidate, PrevisVideoChoice, PrevisVideoChooser as PrevisVideoChooserSession } from '@gorenku/studio-codex/previs-video';
import { CodexPanelNotice } from '@/features/codex-panels/codex-panel-notice';
import { useCodexAnswerPanel } from '@/features/codex-panels/use-codex-answer-panel';
import { usePanelMediaLibrary, usePanelMediaUrl, type PanelMediaLibrary } from '@/features/codex-panels/use-panel-media';
import { connectPrevisVideoChooserApp, createPrevisVideoChooserApp, notifyPrevisVideoChoice, respondToPrevisVideoChooser } from '@/services/codex-previs-video';
import { Alert, AlertDescription } from '@/ui/alert';
import { Button } from '@/ui/button';
import { VideoPlayer } from '@/ui/video-player';

const PREVIS_VIDEO_CHOOSER_PANEL = {
  appName: 'Renku previs video chooser',
  resultKey: 'chooser',
  create: createPrevisVideoChooserApp,
  connect: connectPrevisVideoChooserApp,
  failures: { opening: 'The previs video chooser could not be opened.', interaction: 'The previs video choice failed.' },
};

function chosenCandidate(chooser: PrevisVideoChooserSession): PrevisVideoCandidate | undefined {
  const answer = chooser.answer;
  if (answer?.status !== 'chosen') return undefined;
  return chooser.candidates.find((candidate) => candidate.previsRevisionId === answer.previsRevisionId && candidate.coverageVideoId === answer.coverageVideoId);
}

export function PrevisVideoChooser() {
  const interaction = useCodexAnswerPanel<PrevisVideoChooserSession>(PREVIS_VIDEO_CHOOSER_PANEL);
  const media = usePanelMediaLibrary(interaction.bridge);
  const { panel: chooser } = interaction;
  if (!chooser) {
    return (
      <section className='image-edit p-4'>
        {interaction.error
          ? <Alert variant='destructive'><AlertDescription>{interaction.error}</AlertDescription></Alert>
          : <p role='status' className='m-0 text-sm text-[var(--dd-muted-fg)]'>Loading previs videos…</p>}
      </section>
    );
  }
  const disabled = !interaction.connected || interaction.busy;
  const notice = <CodexPanelNotice error={interaction.error} notificationPending={interaction.notificationPending} busy={interaction.busy} onRetryNotification={() => { void interaction.retryNotification(); }} />;
  const respond = (choice: PrevisVideoChoice) => {
    void interaction.answer(
      (connected, current) => respondToPrevisVideoChooser(connected, { chooserId: current.chooserId, choice }),
      notifyPrevisVideoChoice,
    );
  };

  if (chooser.answer?.status === 'canceled') {
    return <section aria-label='Previs video choice' className='image-edit rounded-xl border border-[var(--dd-border)]'>{notice}<p className='m-0 px-4 py-3 text-[13px] text-[var(--dd-muted-fg)]'>Previs video choice canceled.</p></section>;
  }
  const chosen = chosenCandidate(chooser);
  if (chosen) {
    return (
      <section aria-label='Previs video choice' className='image-edit overflow-hidden rounded-xl border border-[var(--dd-border)]'>
        {notice}
        <div className='flex flex-wrap items-center gap-4 px-4 py-3'>
          <div className='relative w-[240px] flex-none'>
            <span aria-hidden className='absolute left-2 top-2 z-10 grid size-5 place-items-center rounded-full bg-[var(--dd-primary)] text-[var(--dd-primary-fg)]'><Check className='size-3' /></span>
            <CandidateVideo candidate={chosen} media={media} />
          </div>
          <div>
            <b className='block text-[12.5px]'>{chosen.name}</b>
            <span className='text-[11.5px] text-[var(--dd-muted-fg)]'>Chosen</span>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section aria-label='Choose a previs video' className='image-edit overflow-hidden rounded-xl border border-[var(--dd-border)]'>
      <header className='px-[18px] pb-2.5 pt-3.5'>
        <h1 className='m-0 text-sm font-semibold'>Choose a previs video</h1>
      </header>
      {notice}
      <ul aria-label='Previs videos' className='m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 px-[18px] pb-4 pt-1'>
        {chooser.candidates.map((candidate) => (
          <li key={`${candidate.previsRevisionId}:${candidate.coverageVideoId ?? 'cut'}`} className='flex flex-col gap-2 rounded-[10px] border border-[var(--dd-border)] bg-[var(--dd-card)] p-1.5'>
            <CandidateVideo candidate={candidate} media={media} />
            <span className='flex flex-wrap items-center gap-2 px-0.5 pb-0.5'>
              <b className='min-w-0 flex-1 text-xs font-semibold'>{candidate.name}</b>
              <Button
                type='button'
                size='sm'
                disabled={disabled}
                onClick={() => respond({ status: 'chosen', previsRevisionId: candidate.previsRevisionId, coverageVideoId: candidate.coverageVideoId })}
                className='bg-[var(--dd-primary)] font-semibold text-[var(--dd-primary-fg)] hover:bg-[var(--dd-primary)] hover:brightness-105'
              >
                Use this video
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <footer className='flex justify-end border-t border-[var(--dd-border)] px-[18px] py-3'>
        <Button type='button' variant='outline' size='sm' disabled={disabled} onClick={() => respond({ status: 'canceled' })}>Cancel</Button>
      </footer>
    </section>
  );
}

function CandidateVideo(input: { candidate: PrevisVideoCandidate; media: PanelMediaLibrary }) {
  const { url, failed } = usePanelMediaUrl(input.media, input.candidate.videoUri);
  if (!url) {
    return (
      <span className='grid aspect-video w-full place-items-center rounded-lg bg-[var(--dd-muted)] text-[11px] text-[var(--dd-muted-fg)]'>
        {failed ? 'Video unavailable' : null}
      </span>
    );
  }
  return <VideoPlayer src={url} title={input.candidate.name} className='aspect-video w-full object-contain' />;
}
