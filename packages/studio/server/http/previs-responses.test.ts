import { expect, it } from 'vitest';
import { toStudioPrevisResponse } from './previs-responses.js';
import { makeAssetFile } from '../testing/route-fixtures.js';

it('exposes exact audio identifiers through the Asset endpoint without retained source paths', () => {
  const response = toStudioPrevisResponse('a movie', {
    project: { projectName: 'a movie', projectFolder: '/private/project' }, shotPlanId: 'plan', sourceDirectory: 'previs/source', resourceKeys: [],
    revisions: [{ id: 'revision', number: 1, createdAt: '', sourceDirectory: 'private/revisions/1', render: null, coverageVideos: [], clips: { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: [] }, description: '# Exact\n', warnings: [],
      playback: { frameRate: { numerator: 24, denominator: 1 }, frameCount: 240, segments: [{ id: 'wide', label: 'Wide', startFrame: 0 }, { id: 'close', label: 'Close', startFrame: 48 }], subjects: [{ key: 'speaker', label: 'Speaker', color: '#112233' }], cues: [{ id: 'line', kind: 'dialogue', speaker: 'speaker', startFrame: 0, text: 'Voice', audio: { assetFileId: 'file two', offsetSeconds: 3 } }, { id: 'step', kind: 'action', startFrame: 48, subject: 'speaker', text: 'Steps forward' }, { id: 'hold', kind: 'camera', startFrame: 48, text: 'Hold' }] } }],
  });
  expect(JSON.stringify(response)).not.toContain('private');
  expect(JSON.stringify(response)).not.toContain('sourceDirectory');
  expect(response.revisions[0]?.playback?.cues[0]).toMatchObject({ kind: 'dialogue', audio: { url: '/studio-api/projects/a%20movie/asset-files/file%20two' } });
  expect(response.revisions[0]?.playback?.cues.slice(1)).toEqual([{ id: 'step', kind: 'action', startFrame: 48, subject: 'speaker', text: 'Steps forward' }, { id: 'hold', kind: 'camera', startFrame: 48, text: 'Hold' }]);
  expect(response.revisions[0]?.playback?.segments[1]).toEqual({ id: 'close', label: 'Close', startFrame: 48 });
  expect(response.revisions[0]?.description).toBe('# Exact\n');
});

it('serves each coverage video like the cut video, without its project path', () => {
  const clips = { project: { projectName: 'movie' }, shotPlanId: 'plan', previsRevisionId: 'revision', clips: [], assetFiles: [], unassignedAssetFiles: [], sources: [], resourceKeys: [] };
  const response = toStudioPrevisResponse('a movie', {
    project: { projectName: 'a movie', projectFolder: '/private/project' }, shotPlanId: 'plan', sourceDirectory: 'previs/source', resourceKeys: [],
    revisions: [{ id: 'revision', number: 2, createdAt: '', sourceDirectory: 'private/revisions/2', render: makeAssetFile('cut file'), description: null, warnings: [], playback: null, clips,
      coverageVideos: [
        { id: 'previs_coverage_close', cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, video: makeAssetFile('close file') },
        { id: 'previs_coverage_missing', cameraKey: 'wide', cameraLabel: 'Master wide', startFrame: 0, endFrame: 48, video: null },
      ] }],
  });
  const [close, missing] = response.revisions[0]?.coverageVideos ?? [];
  expect(close).toMatchObject({ id: 'previs_coverage_close', cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, video: { id: 'close file', url: '/studio-api/projects/a%20movie/asset-files/close%20file' } });
  expect(close?.video).not.toHaveProperty('projectRelativePath');
  expect(missing?.video).toBeNull();
});
