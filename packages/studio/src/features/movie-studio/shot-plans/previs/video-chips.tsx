import { formatPrevisSeconds, formatPrevisVideoTimes } from '@gorenku/studio-core/client';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import type { StudioPrevisRevision } from '@/services/shot-plan-previs/contracts';
import { previsCoverageVideos } from './use-previs-video';

const EDIT = 'edit';

/** One chip per video of a revision that recorded coverage: the edit first, then each coverage video. */
export function PrevisVideoChips({ revision, coverageVideoId, onChoose }: {
  revision: StudioPrevisRevision | null;
  coverageVideoId: string | null;
  onChoose: (coverageVideoId: string | null) => void;
}) {
  const coverageVideos = previsCoverageVideos(revision);
  const playback = revision?.playback;
  if (!playback || !coverageVideos.length) return null;
  return <ToggleGroup type='single' aria-label='Previs video' value={coverageVideoId ?? EDIT}
    onValueChange={(value) => { if (value) onChoose(value === EDIT ? null : value); }}>
    <ToggleGroupItem value={EDIT} className='h-7 px-2.5'>Edit · {formatPrevisSeconds(playback.frameCount, playback.frameRate)} s</ToggleGroupItem>
    {coverageVideos.map((video) => <ToggleGroupItem key={video.id} value={video.id} className='h-7 px-2.5'>
      {video.cameraLabel} · {formatPrevisVideoTimes(video.startFrame, video.endFrame, playback.frameRate)}
    </ToggleGroupItem>)}
  </ToggleGroup>;
}
