import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { createStudioCoordinationService } from './service.js';

describe('studio current address', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-url-'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('G4: gives the local server\'s address, or none when no local server runs', async () => {
    vi.stubEnv('RENKU_EDITION', undefined);
    const coordination = createStudioCoordinationService({ homeDir });
    expect((await coordination.readStudioCurrent()).studio).toEqual({ running: false, url: null });

    await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' });

    expect((await coordination.readStudioCurrent()).studio).toEqual({ running: true, url: 'http://127.0.0.1:5173' });
  });

  it('G4: gives the public address in Renku Cloud', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    vi.stubEnv('RENKU_PUBLIC_ORIGIN', 'https://cloud.renku.example');
    await claimStudioRuntimeDescriptor({ homeDir, host: '0.0.0.0', port: 5173, serverUrl: 'http://0.0.0.0:5173' });

    expect((await createStudioCoordinationService({ homeDir }).readStudioCurrent()).studio).toEqual({
      running: true, url: 'https://cloud.renku.example',
    });
  });

  it('fails clearly when Renku Cloud started it without a public address', async () => {
    vi.stubEnv('RENKU_EDITION', 'cloud');
    vi.stubEnv('RENKU_PUBLIC_ORIGIN', undefined);

    await expect(createStudioCoordinationService({ homeDir }).readStudioCurrent()).rejects.toMatchObject({ code: 'STUDIO_COORDINATION045' });
  });
});
