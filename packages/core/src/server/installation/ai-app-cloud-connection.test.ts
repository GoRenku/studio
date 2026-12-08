import { beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { readRenkuInstallation } from './installation-paths.js';
import { connectAiAppsToRenkuCloud, disconnectAiAppsFromRenkuCloud } from './ai-app-cloud-connection.js';

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }));
vi.mock('./installation-paths.js', () => ({ readRenkuInstallation: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readRenkuInstallation).mockReturnValue({ productRoot: '/custom/product', installRoot: '/custom/root', binRoot: '/custom/bin', installer: '/custom/product/distribution/install.sh' });
  vi.mocked(spawnSync).mockReturnValue({ status: 0 } as ReturnType<typeof spawnSync>);
});

describe('Renku Cloud in the AI apps', () => {
  it('hands each action to the installed setup, in the open, with its lines on stderr', () => {
    connectAiAppsToRenkuCloud();
    disconnectAiAppsFromRenkuCloud();
    expect(spawnSync).toHaveBeenNthCalledWith(1, process.execPath, ['/custom/product/distribution/renku-cloud-connection.mjs', 'connect'], expect.objectContaining({ stdio: ['inherit', process.stderr, 'inherit'] }));
    expect(spawnSync).toHaveBeenNthCalledWith(2, process.execPath, ['/custom/product/distribution/renku-cloud-connection.mjs', 'disconnect'], expect.objectContaining({ stdio: ['inherit', process.stderr, 'inherit'] }));
  });

  it('passes the install folder, which holds Renku\'s Claude plugin folder', () => {
    connectAiAppsToRenkuCloud();
    expect(spawnSync).toHaveBeenCalledWith(process.execPath, expect.any(Array), expect.objectContaining({ env: expect.objectContaining({ RENKU_INSTALL_ROOT: '/custom/root' }) }));
  });

  it('fails with a structured error when the setup step does not complete', () => {
    vi.mocked(spawnSync).mockReturnValue({ status: 1 } as ReturnType<typeof spawnSync>);
    expect(() => connectAiAppsToRenkuCloud()).toThrow(StructuredError);
    expect(() => connectAiAppsToRenkuCloud()).toThrow(expect.objectContaining({ code: 'CORE_CLOUD_AI_APP_CONNECTION_FAILED' }));
  });

  it('says what to do when Renku is not an installed product, before running anything', () => {
    vi.mocked(readRenkuInstallation).mockImplementation(() => { throw new StructuredError({ code: 'UPDATE001', message: 'not installed' }); });
    expect(() => disconnectAiAppsFromRenkuCloud()).toThrow(expect.objectContaining({ code: 'CORE_CLOUD_AI_APP_CONNECTION_FAILED' }));
    expect(spawnSync).not.toHaveBeenCalled();
  });
});
