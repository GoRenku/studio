import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import { fakeProjectDataService } from '../testing/fake-project-data-service.js';
import { createShotPlanStagingRoute } from './shot-plan-staging.js';

const passToken = async (_c: unknown, next: () => Promise<void>) => { await next(); };

function report(staging: unknown) {
  return { project: { id: 'project_movie', projectName: 'movie' }, shotPlanId: 'plan', sceneId: 'scene', title: 'Walk', staging, resolvedHash: null, nextRevisionNumber: 1, resourceKeys: [] };
}

it('passes whole staging documents to Core and adds file URLs', async () => {
  const resolved = { version: 2, staging: {}, location: null, castStandIns: [], propStandIns: [], assetFiles: [{ assetFileId: 'asset_file_1', mediaKind: 'image', projectRelativePath: 'a.png', mimeType: 'image/png' }] };
  const writeShotPlanStaging = vi.fn(async () => report(resolved) as never);
  const app = new Hono().route('/:projectName', createShotPlanStagingRoute({
    projectData: { ...fakeProjectDataService(), writeShotPlanStaging }, requireToken: passToken,
  }));
  const document = { frameCount: 48, anything: 'Core decides' };
  const response = await app.request('/movie/screenplay/shot-plans/plan/staging', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: 1, staging: document }),
  });
  expect(writeShotPlanStaging).toHaveBeenCalledWith({ projectName: 'movie', shotPlanId: 'plan', expectedVersion: 1, staging: document });
  expect((await response.json()).staging.assetFiles[0].url).toBe('/studio-api/projects/movie/asset-files/asset_file_1');
});

it('refuses a malformed envelope before calling Core', async () => {
  const writeShotPlanStaging = vi.fn();
  const recordShotPlanStaging = vi.fn();
  const app = new Hono().route('/:projectName', createShotPlanStagingRoute({
    projectData: { ...fakeProjectDataService(), writeShotPlanStaging, recordShotPlanStaging }, requireToken: passToken,
  }));
  const write = await app.request('/movie/screenplay/shot-plans/plan/staging', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: 'latest', staging: {} }),
  });
  expect(await write.json()).toMatchObject({ error: { code: 'STUDIO_SERVER372' } });
  const record = await app.request('/movie/screenplay/shot-plans/plan/staging/recordings', { method: 'POST', body: new Uint8Array([1, 2, 3]) });
  expect(await record.json()).toMatchObject({ error: { code: 'STUDIO_SERVER372', issues: [
    expect.objectContaining({ code: 'STUDIO_SERVER371' }),
    expect.objectContaining({ code: 'STUDIO_SERVER373' }),
  ] } });
  const form = new FormData();
  form.set('manifest', JSON.stringify({ coverage: [{ camera: 'close', startFrame: 4, endFrame: 8, part: 'coverage-1' }] }));
  form.set('cut', new Blob([new Uint8Array([1])], { type: 'video/mp4' }), 'cut.mp4');
  const missingPart = await app.request('/movie/screenplay/shot-plans/plan/staging/recordings', {
    method: 'POST', headers: { 'X-Renku-Staging-Hash': 'a'.repeat(64) }, body: form,
  });
  expect(await missingPart.json()).toMatchObject({ error: { code: 'STUDIO_SERVER372', issues: [
    expect.objectContaining({ code: 'STUDIO_SERVER374', location: expect.objectContaining({ path: ['manifest', 'coverage', '0', 'part'] }) }),
  ] } });
  expect(writeShotPlanStaging).not.toHaveBeenCalled();
  expect(recordShotPlanStaging).not.toHaveBeenCalled();
});

it('uploads the cut and every coverage video with the staging fingerprint', async () => {
  const recordShotPlanStaging = vi.fn(async () => ({ revision: { number: 1 } }));
  const app = new Hono().route('/:projectName', createShotPlanStagingRoute({
    projectData: { ...fakeProjectDataService(), recordShotPlanStaging } as never, requireToken: passToken,
  }));
  const hash = 'a'.repeat(64);
  const form = new FormData();
  form.set('manifest', JSON.stringify({ coverage: [{ camera: 'close', startFrame: 4, endFrame: 8, part: 'coverage-1' }] }));
  form.set('cut', new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' }), 'cut.mp4');
  form.set('coverage-1', new Blob([new Uint8Array([4, 5])], { type: 'video/mp4' }), 'coverage-1.mp4');
  await app.request('/movie/screenplay/shot-plans/plan/staging/recordings', { method: 'POST', headers: { 'X-Renku-Staging-Hash': hash }, body: form });
  expect(recordShotPlanStaging).toHaveBeenCalledWith({
    projectName: 'movie', shotPlanId: 'plan', resolvedHash: hash, cutVideo: new Uint8Array([1, 2, 3]),
    coverageVideos: [{ camera: 'close', startFrame: 4, endFrame: 8, video: new Uint8Array([4, 5]) }],
  });
});
