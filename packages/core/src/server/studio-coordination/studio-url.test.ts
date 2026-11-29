import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { currentCoreHost, runWithCoreHost, type CoreHost } from '../core-host/core-host.js';
import { claimStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { createStudioCoordinationService } from './service.js';
import { readRenkuPublicOrigin } from './studio-url.js';

function cloudHost(): CoreHost {
  return { ...currentCoreHost(), edition: { kind: 'cloud', publicOrigin: 'https://cloud.renku.example' } };
}

describe('studio current address', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-url-'));
  });

  it('G4: gives the local server\'s address, or none when no local server runs', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    expect((await coordination.readStudioCurrent()).studio).toEqual({ running: false, url: null });

    await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' });

    expect((await coordination.readStudioCurrent()).studio).toEqual({ running: true, url: 'http://127.0.0.1:5173' });
  });

  it('G4: gives the public address the cloud host names in Renku Cloud', async () => {
    await claimStudioRuntimeDescriptor({ homeDir, host: '0.0.0.0', port: 5173, serverUrl: 'http://0.0.0.0:5173' });

    await expect(runWithCoreHost(cloudHost(), async () => (await createStudioCoordinationService({ homeDir }).readStudioCurrent()).studio)).resolves.toEqual({
      running: true, url: 'https://cloud.renku.example',
    });
  });

  it('has no public origin on a person\'s own computer', () => {
    expect(() => readRenkuPublicOrigin()).toThrowError(expect.objectContaining({ code: 'STUDIO_COORDINATION045' }));
    expect(runWithCoreHost(cloudHost(), () => readRenkuPublicOrigin())).toBe('https://cloud.renku.example');
  });
});
