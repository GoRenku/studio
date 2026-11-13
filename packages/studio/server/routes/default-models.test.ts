import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createStudioRuntimeToken } from '../studio-runtime-token.js';
import { createDefaultModelsRoute } from './default-models.js';

describe('Default Model List route', () => {
  it('protects reads with the Studio runtime token', async () => {
    const app = createDefaultModelsRoute({ token: createStudioRuntimeToken(), read: async () => ({ state: 'notLinked' }) });
    expect((await app.request('/')).status).toBe(403);
  });

  it('returns notLinked before any agent linked the list', async () => {
    const homeDir = await mkdtemp(path.join(os.tmpdir(), 'renku-default-models-route-'));
    try {
      const response = await createDefaultModelsRoute({ homeDir }).request('/');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ resource: { state: 'notLinked' } });
    } finally {
      await rm(homeDir, { recursive: true, force: true });
    }
  });

  it('serializes the linked generationTypes unchanged', async () => {
    const resource = {
      state: 'linked' as const,
      file: '/fictional/skills/media-producer/references/default-models.json',
      generationTypes: {
        image: [],
        imageEdit: [{ model: 'fictional-edit', name: 'Fictional Edit', providers: [{ provider: 'provider-one', route: 'route/fictional-edit' }], recommendedFor: ['provider-one'] }],
        video: [],
        audio: [],
      },
    };
    const response = await createDefaultModelsRoute({ read: async () => resource }).request('/');
    expect(await response.json()).toEqual({ resource });
  });
});
