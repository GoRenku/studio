import { useMemo } from 'react';
import type { StudioPrevisCoverageVideo, StudioPrevisRevision, StudioShotPlanClips } from '@/services/shot-plan-previs/contracts';
import type { StudioShotAssetFile } from '@/services/studio-shot-plans-contracts';

/** Where a coverage video sits on the scene clock. Frames are scene frames; endFrame is exclusive. */
export interface PrevisCoverageClock {
  startFrame: number;
  endFrame: number;
  /** Scene seconds of the video's first frame. */
  start: number;
  /** Scene seconds of the whole scene. */
  sceneDuration: number;
}

/** The video the Previs monitor plays: the revision's cut, or one of its coverage videos. */
export interface PrevisVideo {
  /** `null` for the edit. */
  coverageVideoId: string | null;
  file: StudioShotAssetFile | null;
  /** `null` for the edit, whose clock is the scene clock. */
  clock: PrevisCoverageClock | null;
  /** Only the clips made from this video. */
  clips: StudioShotPlanClips | undefined;
}

/** Coverage videos the tab can place on the scene clock; a revision without playback timing has none. */
export function previsCoverageVideos(revision: StudioPrevisRevision | null): StudioPrevisCoverageVideo[] {
  return revision?.playback ? revision.coverageVideos : [];
}

/** The chosen video of a revision, or `null` when the revision has no such coverage video. */
export function choosePrevisVideo(revision: StudioPrevisRevision | null, coverageVideoId: string | undefined): PrevisVideo | null {
  if (!revision) return { coverageVideoId: null, file: null, clock: null, clips: undefined };
  if (!coverageVideoId) return { coverageVideoId: null, file: revision.render, clock: null, clips: previsVideoClips(revision.clips, null) };
  const coverageVideo = previsCoverageVideos(revision).find((entry) => entry.id === coverageVideoId);
  const playback = revision.playback;
  if (!playback || !coverageVideo) return null;
  const seconds = (frame: number) => frame * playback.frameRate.denominator / playback.frameRate.numerator;
  return {
    coverageVideoId: coverageVideo.id,
    file: coverageVideo.video,
    clock: { startFrame: coverageVideo.startFrame, endFrame: coverageVideo.endFrame, start: seconds(coverageVideo.startFrame), sceneDuration: seconds(playback.frameCount) },
    clips: previsVideoClips(revision.clips, coverageVideo.id),
  };
}

/** Whether a scene frame lies outside a coverage video's stretch; nothing is outside the edit. */
export function isOutsideClock(clock: PrevisCoverageClock | null, frame: number): boolean {
  return Boolean(clock && (frame < clock.startFrame || frame >= clock.endFrame));
}

/** The clips made from one video. Unassigned takes belong to no video and stay with the edit. */
export function previsVideoClips(report: StudioShotPlanClips, coverageVideoId: string | null): StudioShotPlanClips {
  const clips = report.clips.filter((clip) => clip.coverageVideoId === coverageVideoId);
  const files = new Set(clips.flatMap((clip) => clip.takes.map((take) => take.assetFileId)));
  return {
    ...report,
    clips,
    assetFiles: report.assetFiles.filter((assetFile) => files.has(assetFile.id)),
    unassignedAssetFiles: coverageVideoId === null ? report.unassignedAssetFiles : [],
  };
}

export function usePrevisVideo(revision: StudioPrevisRevision | null, coverageVideoId: string | undefined) {
  return useMemo(() => choosePrevisVideo(revision, coverageVideoId), [revision, coverageVideoId]);
}
