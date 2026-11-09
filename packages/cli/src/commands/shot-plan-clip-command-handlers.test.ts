import { expect, it, vi } from 'vitest';
import { createProjectDataService } from '@gorenku/studio-core/server';
import { shotPlanClipCommandHandlers } from './shot-plan-clip-command-handlers.js';

it('parses exact numeric pairs without matching titles and delegates Core selection', async () => {
  const projectDataService = createProjectDataService();
  const take = { id: 'take', clipId: 'clip', number: 2, title: 'Initial', assetFileId: 'file', sourceTakeId: null, createdAt: '' };
  const resolve = vi.spyOn(projectDataService, 'resolveShotPlanClipTake').mockResolvedValue(take);
  const runtime = { projectDataService, projectName: 'movie', homeDir: '/fixture', json: true, io: { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } } };
  const handler = shotPlanClipCommandHandlers.find((entry) => entry.path.join(' ') === 'clip take resolve')!;
  expect(await handler.run({ runtime, flags: { shotPlan: 'plan', previsRevision: 'revision', number: '3.2' } })).toBe(take);
  expect(resolve).toHaveBeenCalledWith({ projectName: 'movie', homeDir: '/fixture', shotPlanId: 'plan', previsRevisionId: 'revision', clipNumber: 3, takeNumber: 2 });
  expect(() => handler.run({ runtime, flags: { number: 'Initial' } })).toThrow('Use a clip.take number');
});

it('makes a clip from the cut, or from the named coverage video, and lets Core check the video', async () => {
  const projectDataService = createProjectDataService();
  const report = { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: [] };
  const create = vi.spyOn(projectDataService, 'createShotPlanClip').mockResolvedValue(report);
  const runtime = { projectDataService, projectName: 'movie', homeDir: '/fixture', json: true, io: { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } } };
  const handler = shotPlanClipCommandHandlers.find((entry) => entry.path.join(' ') === 'clip create')!;
  await handler.run({ runtime, flags: { shotPlan: 'plan', previsRevision: 'revision' } });
  expect(create).toHaveBeenLastCalledWith({ projectName: 'movie', homeDir: '/fixture', shotPlanId: 'plan', previsRevisionId: 'revision', coverageVideoId: null });
  await handler.run({ runtime, flags: { shotPlan: 'plan', previsRevision: 'revision', coverageVideo: 'previs_coverage_close' } });
  expect(create).toHaveBeenLastCalledWith({ projectName: 'movie', homeDir: '/fixture', shotPlanId: 'plan', previsRevisionId: 'revision', coverageVideoId: 'previs_coverage_close' });
});
