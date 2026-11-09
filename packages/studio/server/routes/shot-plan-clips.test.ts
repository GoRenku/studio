import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import { createStructuredError } from '@gorenku/studio-diagnostics';
import { fakeProjectDataService } from '../testing/fake-project-data-service.js';
import { createShotPlanClipsRoute } from './shot-plan-clips.js';

it('delegates explicit selection and keeps the Core resource envelope', async () => {
  const report = { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: ['surface:scene:scene:shot-plans'] };
  const selectShotPlanClipTake = vi.fn(async () => report);
  const app = new Hono().route('/:projectName', createShotPlanClipsRoute({
    projectData: { ...fakeProjectDataService(), selectShotPlanClipTake }, requireToken: async (_c, next) => { await next(); },
  }));
  const response = await app.request('/movie/screenplay/clips/clip/selection', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ takeId: 'take' }) });
  expect(selectShotPlanClipTake).toHaveBeenCalledWith({ projectName: 'movie', clipId: 'clip', takeId: 'take' });
  expect(await response.json()).toEqual(report);
  selectShotPlanClipTake.mockRejectedValueOnce(createStructuredError({ code: 'CORE_SHOT_PLAN_CLIP_SELECTION_INVALID', message: 'Choose a take of this clip.' }));
  const invalid = await app.request('/movie/screenplay/clips/clip/selection', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ takeId: 'wrong' }) });
  expect(await invalid.json()).toMatchObject({ error: { code: 'CORE_SHOT_PLAN_CLIP_SELECTION_INVALID' } });
});

it('passes the chosen coverage video to Core and checks only the request envelope', async () => {
  const report = { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: [] };
  const createShotPlanClip = vi.fn(async () => report);
  const app = new Hono().route('/:projectName', createShotPlanClipsRoute({
    projectData: { ...fakeProjectDataService(), createShotPlanClip }, requireToken: async (_c, next) => { await next(); },
  }));
  const path = '/movie/screenplay/shot-plans/plan/previs/revision/clips';
  expect((await app.request(path, { method: 'POST' })).status).toBe(200);
  expect(createShotPlanClip).toHaveBeenLastCalledWith({ projectName: 'movie', shotPlanId: 'plan', previsRevisionId: 'revision', coverageVideoId: null });
  await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coverageVideoId: 'previs_coverage_close' }) });
  expect(createShotPlanClip).toHaveBeenLastCalledWith({ projectName: 'movie', shotPlanId: 'plan', previsRevisionId: 'revision', coverageVideoId: 'previs_coverage_close' });
  await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coverageVideoId: null }) });
  expect(createShotPlanClip).toHaveBeenLastCalledWith({ projectName: 'movie', shotPlanId: 'plan', previsRevisionId: 'revision', coverageVideoId: null });

  const invalid = await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coverageVideoId: 7, extra: true }) });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ error: { code: 'STUDIO_SERVER010', issues: [
    expect.objectContaining({ code: 'STUDIO_SERVER012', location: expect.objectContaining({ path: ['extra'] }) }),
    expect.objectContaining({ code: 'STUDIO_SERVER010', location: expect.objectContaining({ path: ['coverageVideoId'] }) }),
  ] } });
  expect(createShotPlanClip).toHaveBeenCalledTimes(3);

  createShotPlanClip.mockRejectedValueOnce(createStructuredError({ code: 'CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID', message: 'Choose a coverage video of this revision.' }));
  const foreign = await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coverageVideoId: 'previs_coverage_other' }) });
  expect(await foreign.json()).toMatchObject({ error: { code: 'CORE_SHOT_PLAN_CLIP_COVERAGE_VIDEO_INVALID' } });
});
