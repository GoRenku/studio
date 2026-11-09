// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePrevis, type PrevisRouteChange } from './use-previs';
import { readStudioShotPlanPrevis } from '@/services/shot-plan-previs/api';
import type { StudioPrevisRevision } from '@/services/shot-plan-previs/contracts';

vi.mock('@/services/shot-plan-previs/api');
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const revision = (number: number): StudioPrevisRevision => ({ id: String(number), number, createdAt: '', render: null, coverageVideos: [], description: null, playback: null, clips: { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: [] }, warnings: [] });

/** Keeps the route the way Studio navigation would, and records each change. */
function renderRoutedPrevis(initialRevisionId?: string) {
  const changes: Array<Parameters<PrevisRouteChange>> = [];
  const hook = renderHook(() => {
    const [revisionId, setRevisionId] = useState(initialRevisionId);
    const onRoute = useCallback<PrevisRouteChange>((next, history) => { changes.push([next, history]); setRevisionId(next.previsRevisionId); }, []);
    return usePrevis('movie', 'scene', 'plan', revisionId, onRoute);
  });
  return { ...hook, changes };
}

it('shows the route revision, writes the latest into an empty route and follows newly recorded latest revisions', async () => {
  let revisions = [revision(1), revision(2)];
  vi.mocked(readStudioShotPlanPrevis).mockImplementation(async () => ({ shotPlanId: 'plan', revisions, resourceKeys: [] }));
  const { result, changes } = renderRoutedPrevis();
  await waitFor(() => expect(result.current.revision?.number).toBe(2));
  expect(changes).toEqual([[{ previsRevisionId: '2' }, 'replace']]);
  revisions = [...revisions, revision(3)];
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.revision?.number).toBe(3));
  expect(changes.at(-1)).toEqual([{ previsRevisionId: '3' }, 'replace']);
  act(() => result.current.showRevision('1'));
  expect(changes.at(-1)).toEqual([{ previsRevisionId: '1' }, 'push']);
  revisions = [...revisions, revision(4)];
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.resource?.revisions).toHaveLength(4));
  expect(result.current.revision?.number).toBe(1);
  expect(changes).toHaveLength(3);
});

it('keeps the chosen video with its revision and reports a revision the plan does not have', async () => {
  vi.mocked(readStudioShotPlanPrevis).mockImplementation(async () => ({ shotPlanId: 'plan', revisions: [revision(1), revision(2)], resourceKeys: [] }));
  const { result, changes } = renderRoutedPrevis('1');
  await waitFor(() => expect(result.current.revision?.number).toBe(1));
  act(() => result.current.showVideo('previs_coverage_close'));
  expect(changes.at(-1)).toEqual([{ previsRevisionId: '1', previsCoverageVideoId: 'previs_coverage_close' }, 'push']);
  act(() => result.current.showVideo(null));
  expect(changes.at(-1)).toEqual([{ previsRevisionId: '1' }, 'push']);

  const stale = renderRoutedPrevis('gone');
  await waitFor(() => expect(stale.result.current.unavailable).toBe(true));
  expect(stale.result.current.revision).toBeNull();
  expect(stale.changes).toEqual([]);
  act(() => stale.result.current.showLatest?.());
  expect(stale.changes).toEqual([[{ previsRevisionId: '2' }, 'replace']]);
});

it('refreshes attribution on source-scene selection and discard events without reloading unrelated scenes', async () => {
  const resourceKeys = ['surface:scene:scene:shot-plans', 'surface:scene:source-scene:shot-plans'];
  const source = { takeId: 'source-take', shotPlanId: 'source-plan', shotPlanTitle: 'Source', revisionNumber: 1, clipNumber: 1, takeNumber: 1, selectedTakeNumber: 1 as number | null };
  vi.mocked(readStudioShotPlanPrevis).mockImplementation(async () => ({
    shotPlanId: 'plan', resourceKeys, revisions: [{
      id: 'revision', number: 1, createdAt: '', render: null, coverageVideos: [], description: null, playback: null, warnings: [],
      clips: { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [{ ...source }], resourceKeys },
    }],
  }));
  const { result } = renderHook(() => usePrevis('movie', 'scene', 'plan', 'revision', vi.fn()));
  await waitFor(() => expect(result.current.revision?.clips.sources[0]?.selectedTakeNumber).toBe(1));
  const emit = (scene: string, projectName = 'movie') => act(() => {
    window.dispatchEvent(new CustomEvent('renku:studio-resource-changed', { detail: { projectName, resourceKeys: [`surface:scene:${scene}:shot-plans`] } }));
  });
  emit('unrelated-scene');
  emit('source-scene', 'another-movie');
  expect(readStudioShotPlanPrevis).toHaveBeenCalledOnce();
  source.selectedTakeNumber = 2;
  emit('source-scene');
  await waitFor(() => expect(result.current.revision?.clips.sources[0]?.selectedTakeNumber).toBe(2));
  source.selectedTakeNumber = null;
  emit('source-scene');
  await waitFor(() => expect(result.current.revision?.clips.sources[0]?.selectedTakeNumber).toBeNull());
  expect(readStudioShotPlanPrevis).toHaveBeenCalledTimes(3);
});
