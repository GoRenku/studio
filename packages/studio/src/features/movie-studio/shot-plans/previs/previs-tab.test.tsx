// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readStudioShotPlanPrevis } from '@/services/shot-plan-previs/api';
import type { StudioPrevisRevision } from '@/services/shot-plan-previs/contracts';
import { rawClipFixture } from './clip-playback-fixtures';
import { PrevisTab } from './previs-tab';

vi.mock('@/services/shot-plan-previs/api');
vi.mock('./use-clip-durations', () => ({ useClipDurations: () => ({}) }));
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

function revision(): StudioPrevisRevision {
  const clips = rawClipFixture([3]);
  const file = (id: string) => ({ ...clips.assetFiles[0]!, id, url: `/${id}.mp4` });
  return {
    id: 'revision-2', number: 2, createdAt: '', description: null, warnings: [], clips, render: file('cut'),
    coverageVideos: [{ id: 'previs_coverage_close', cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, video: file('close') }],
    playback: { frameRate: { numerator: 24, denominator: 1 }, frameCount: 720, segments: [], subjects: [], cues: [{ id: 'hold', kind: 'camera', startFrame: 100, text: 'Hold' }] },
  };
}

it('plays the chosen coverage video on the scene clock with only its own takes', async () => {
  vi.mocked(readStudioShotPlanPrevis).mockResolvedValue({ shotPlanId: 'plan', resourceKeys: [], revisions: [revision()] });
  const onPrevisVideo = vi.fn();
  const { container } = render(<PrevisTab projectName='movie' sceneId='scene' shotPlanId='plan'
    previsRevisionId='revision-2' previsCoverageVideoId='previs_coverage_close' onPrevisVideo={onPrevisVideo} />);
  await waitFor(() => expect(container.querySelector('video')?.getAttribute('src')).toBe('/close.mp4'));
  expect(screen.getByText('No takes from this video yet')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Loukas close · 24.0–30.0 s' }).getAttribute('aria-checked')).toBe('true');
  expect(container.querySelector('[data-cue-id=hold]')?.getAttribute('data-outside')).toBe('true');
  fireEvent.click(screen.getByRole('radio', { name: 'Edit · 30.0 s' }));
  expect(onPrevisVideo).toHaveBeenLastCalledWith({ previsRevisionId: 'revision-2' }, 'push');
  expect(onPrevisVideo).toHaveBeenCalledOnce();
});

it('keeps the cut exactly as before: its video, its clips and no dimmed cues', async () => {
  vi.mocked(readStudioShotPlanPrevis).mockResolvedValue({ shotPlanId: 'plan', resourceKeys: [], revisions: [revision()] });
  const { container } = render(<PrevisTab projectName='movie' sceneId='scene' shotPlanId='plan' previsRevisionId='revision-2' onPrevisVideo={vi.fn()} />);
  await waitFor(() => expect(container.querySelectorAll('video')[0]?.getAttribute('src')).toBe('/cut.mp4'));
  expect(container.querySelectorAll('video')[1]?.getAttribute('src')).toBe('/clip-0.mp4');
  expect(container.querySelector('[data-cue-id=hold]')?.hasAttribute('data-outside')).toBe(false);
  expect(container.querySelector('[data-previs-stretch]')).toBeNull();
});

it('shows no chips for a revision without coverage videos', async () => {
  vi.mocked(readStudioShotPlanPrevis).mockResolvedValue({ shotPlanId: 'plan', resourceKeys: [], revisions: [{ ...revision(), coverageVideos: [] }] });
  const { container } = render(<PrevisTab projectName='movie' sceneId='scene' shotPlanId='plan' previsRevisionId='revision-2' onPrevisVideo={vi.fn()} />);
  await waitFor(() => expect(container.querySelector('video')?.getAttribute('src')).toBe('/cut.mp4'));
  expect(screen.queryByRole('group', { name: 'Previs video' })).toBeNull();
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
});

it('reports a coverage video the revision does not have', async () => {
  vi.mocked(readStudioShotPlanPrevis).mockResolvedValue({ shotPlanId: 'plan', resourceKeys: [], revisions: [revision()] });
  const onPrevisVideo = vi.fn();
  render(<PrevisTab projectName='movie' sceneId='scene' shotPlanId='plan' previsRevisionId='revision-2' previsCoverageVideoId='previs_coverage_gone' onPrevisVideo={onPrevisVideo} />);
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This selection is not available for this Shot Plan.'));
  fireEvent.click(screen.getByRole('button', { name: 'Show latest revision' }));
  expect(onPrevisVideo).toHaveBeenLastCalledWith({ previsRevisionId: 'revision-2' }, 'replace');
});
