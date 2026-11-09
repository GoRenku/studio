import { Button } from '@/ui/button';
import { usePrevis, type PrevisRouteChange } from './use-previs';
import { useMonitorPlayback } from './use-monitor-playback';
import { usePrevisVideo, type PrevisVideo } from './use-previs-video';
import { PrevisMonitor } from './monitor';
import { PrevisCues, PrevisLegend } from './cues';
import { PrevisDescription } from './description';

export function PrevisTab({ projectName, sceneId, shotPlanId, previsRevisionId, previsCoverageVideoId, onPrevisVideo }: {
  projectName: string; sceneId: string; shotPlanId: string;
  previsRevisionId?: string; previsCoverageVideoId?: string; onPrevisVideo: PrevisRouteChange;
}) {
  const previs = usePrevis(projectName, sceneId, shotPlanId, previsRevisionId, onPrevisVideo);
  const video = usePrevisVideo(previs.revision, previsCoverageVideoId);
  if (previs.unavailable || !video) {
    return <div className='flex flex-col items-start gap-3 px-5 pb-5 pt-2'>
      <p role='alert' className='text-sm text-destructive'>This selection is not available for this Shot Plan.</p>
      {previs.showLatest ? <Button variant='outline' size='sm' onClick={previs.showLatest}>Show latest revision</Button> : null}
    </div>;
  }
  return <PrevisWorkspace key={`${previs.revision?.id ?? 'empty'}:${video.coverageVideoId ?? 'cut'}:${video.file?.url ?? 'unavailable'}`} previs={previs} video={video} />;
}

function PrevisWorkspace({ previs, video }: { previs: ReturnType<typeof usePrevis>; video: PrevisVideo }) {
  const clockStart = video.clock?.start ?? 0;
  const monitor = useMonitorPlayback(previs.revision?.playback, video.clips, clockStart);
  const playback = monitor.previs;
  return <div className='flex h-full flex-col overflow-y-auto px-5 pb-5 pt-2'>
    {previs.error ? <div role='alert' className='mb-3 flex items-center gap-3 text-xs text-destructive'>{previs.error}<Button variant='outline' size='sm' onClick={previs.reload}>Retry</Button></div> : null}
    <PrevisMonitor revision={previs.revision} revisions={previs.resource?.revisions ?? []} video={video} projectName={previs.projectName}
      onRevision={(id) => { monitor.pause(); previs.showRevision(id); }} onVideo={(id) => { monitor.pause(); previs.showVideo(id); }} playback={monitor} reload={previs.reload}
      status={previs.error ? 'Previs unavailable' : !previs.resource ? 'Loading Previs…' : undefined} />
    <PrevisLegend revision={previs.revision} />
    <div className='grid min-h-[340px] flex-1 grid-cols-[minmax(0,61fr)_minmax(0,39fr)] gap-4'>
      <PrevisCues revision={previs.revision} time={clockStart + playback.time} duration={playback.duration} activeCue={playback.activeCue} playing={playback.playing} seek={(time, selected) => monitor.seek('previs', time - clockStart, selected)} playDialogue={monitor.playDialogue} selection={playback.selection} clock={video.clock} />
      <PrevisDescription value={previs.revision?.description ?? null} unavailable={previs.revision?.warnings.some((warning) => warning.location.path[0] === 'description')} />
    </div>
  </div>;
}
