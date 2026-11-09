// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectShellWithHttp } from '@/services/studio-project-contracts';
import { readProject } from '@/services/studio-projects-api';
import { useProjectSession } from './use-project-session';

vi.mock('@/services/studio-projects-api');

const project = {
  project: { id: 'project_one', projectName: 'urban-basilica' },
  navigation: { cast: { items: [] }, locations: { items: [] }, props: { items: [] }, screenplay: { screenplay: { scenes: [{ id: 'scene_02' }] } } },
} as unknown as ProjectShellWithHttp;
const previsQuery = 'sceneTab=shotPlans&shotPlan=shot_plan_krezghua&shotPlanTab=previs';

beforeEach(() => { vi.mocked(readProject).mockResolvedValue(project); });
afterEach(() => { cleanup(); vi.resetAllMocks(); window.history.replaceState({}, '', '/'); });

it('reads the Previs revision and video from the route and writes them back', async () => {
  window.history.replaceState({}, '', `/projects/urban-basilica/scenes/scene_02?${previsQuery}&previsRevision=rev_2&previsVideo=previs_coverage_9w2k4h7q`);
  const { result } = renderHook(() => useProjectSession());
  await waitFor(() => expect(result.current.isLoadingProjectRoute).toBe(false));
  expect(result.current.projectSessionError).toBeNull();
  expect(result.current.studioRouteSelection).toEqual({
    type: 'scene', id: 'scene_02', sceneTab: 'shotPlans', shotPlanId: 'shot_plan_krezghua', shotPlanTab: 'previs',
    previsRevisionId: 'rev_2', previsCoverageVideoId: 'previs_coverage_9w2k4h7q',
  });

  const length = window.history.length;
  await act(async () => {
    await result.current.navigateToStudioSelectionRoute({ type: 'scene', id: 'scene_02', sceneTab: 'shotPlans', shotPlanId: 'shot_plan_krezghua', shotPlanTab: 'previs', previsRevisionId: 'rev_3' }, { history: 'replace' });
  });
  expect(`${window.location.pathname}${window.location.search}`).toBe(`/projects/urban-basilica/scenes/scene_02?${previsQuery}&previsRevision=rev_3`);
  expect(window.history.length).toBe(length);
  await act(async () => {
    await result.current.navigateToStudioSelectionRoute({ type: 'scene', id: 'scene_02', sceneTab: 'shotPlans', shotPlanId: 'shot_plan_krezghua', shotPlanTab: 'previs', previsRevisionId: 'rev_3', previsCoverageVideoId: 'previs_coverage_a' });
  });
  expect(window.location.search).toBe(`?${previsQuery}&previsRevision=rev_3&previsVideo=previs_coverage_a`);
  expect(window.history.length).toBe(length + 1);
});

it.each([
  [`sceneTab=shotPlans&shotPlan=plan&shotPlanTab=staging&previsRevision=rev_2`, 'Previs revision route state requires shotPlanTab=previs.'],
  [`${previsQuery}&previsVideo=previs_coverage_a`, 'Previs video route state requires a Previs revision.'],
])('rejects Previs route state the selection does not allow: %s', async (query, message) => {
  window.history.replaceState({}, '', `/projects/urban-basilica/scenes/scene_02?${query}`);
  const { result } = renderHook(() => useProjectSession());
  await waitFor(() => expect(result.current.projectSessionError).toBe(message));
});
