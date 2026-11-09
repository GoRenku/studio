import { expect, it } from 'vitest';
import type { StudioPrevisRevision } from '@/services/shot-plan-previs/contracts';
import { rawClipFixture } from './clip-playback-fixtures';
import { choosePrevisVideo, isOutsideClock } from './use-previs-video';

function revisionWithCoverage(): StudioPrevisRevision {
  const clips = rawClipFixture([3, 5, 4]);
  clips.clips[2]!.coverageVideoId = 'previs_coverage_close';
  clips.unassignedAssetFiles = [{ ...clips.assetFiles[0]!, id: 'loose', url: '/loose.mp4' }];
  const file = (id: string) => ({ ...clips.assetFiles[0]!, id, url: `/${id}.mp4` });
  return {
    id: 'revision', number: 2, createdAt: '', description: null, warnings: [], clips,
    render: file('cut'),
    coverageVideos: [{ id: 'previs_coverage_close', cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, video: file('close') }],
    playback: { frameRate: { numerator: 24, denominator: 1 }, frameCount: 720, cues: [], segments: [], subjects: [] },
  };
}

it('keeps the cut on the scene clock with its own clips and the unassigned takes', () => {
  const video = choosePrevisVideo(revisionWithCoverage(), undefined)!;
  expect(video.coverageVideoId).toBeNull();
  expect(video.file?.url).toBe('/cut.mp4');
  expect(video.clock).toBeNull();
  expect(video.clips?.clips.map((clip) => clip.number)).toEqual([1, 2]);
  expect(video.clips?.assetFiles.map((file) => file.id)).toEqual(['file-0', 'file-1']);
  expect(video.clips?.unassignedAssetFiles.map((file) => file.id)).toEqual(['loose']);
});

it('places a coverage video at its scene time and lists only the clips made from it', () => {
  const video = choosePrevisVideo(revisionWithCoverage(), 'previs_coverage_close')!;
  expect(video.file?.url).toBe('/close.mp4');
  expect(video.clock).toEqual({ startFrame: 576, endFrame: 720, start: 24, sceneDuration: 30 });
  expect(video.clips?.clips.map((clip) => clip.number)).toEqual([3]);
  expect(video.clips?.assetFiles.map((file) => file.id)).toEqual(['file-2']);
  expect(video.clips?.unassignedAssetFiles).toEqual([]);
  expect(isOutsideClock(video.clock, 575)).toBe(true);
  expect(isOutsideClock(video.clock, 576)).toBe(false);
  expect(isOutsideClock(video.clock, 720)).toBe(true);
  expect(isOutsideClock(null, 0)).toBe(false);
});

it('reports a coverage video the revision does not have', () => {
  expect(choosePrevisVideo(revisionWithCoverage(), 'previs_coverage_other')).toBeNull();
  expect(choosePrevisVideo({ ...revisionWithCoverage(), playback: null }, 'previs_coverage_close')).toBeNull();
  expect(choosePrevisVideo(null, 'previs_coverage_close')).toEqual({ coverageVideoId: null, file: null, clock: null, clips: undefined });
});
