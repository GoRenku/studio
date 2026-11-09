import type { Browser } from 'playwright-core';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectDataService } from '@gorenku/studio-core/server';
import { recordStagingInChrome, type ChromeRecordingDependencies } from './chrome-recording.js';
import { parseExpectedVersionFlag } from '../staging-document-flags.js';

const recordingReport = {
  project: { projectName: 'harbor-film' },
  shotPlanId: 'plan-1',
  revision: { id: 'previs_revision_1', number: 3, assetFileId: 'asset_file_1', renderPath: 'scenes/01/previs.mp4', sourceDirectory: 'scenes/01/r003' },
  segmentCount: 2,
  cueCount: 5,
  resourceKeys: [],
};

function runtime(staging: unknown) {
  return {
    projectName: 'harbor-film',
    json: true,
    io: { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } },
    projectDataService: {
      readShotPlanStaging: vi.fn(async () => ({ staging, resolvedHash: 'hash' })),
    } as unknown as ProjectDataService,
  };
}

function fakeChrome(status: unknown, visited: string[]): ChromeRecordingDependencies & { closed: () => boolean; stopped: () => boolean } {
  let closed = false;
  let stopped = false;
  const page = {
    goto: vi.fn(async (url: string) => { visited.push(url); }),
    waitForFunction: vi.fn(async () => ({ jsonValue: async () => status })),
  };
  return {
    launchChrome: async () => ({ newPage: async () => page, close: async () => { closed = true; } }) as unknown as Browser,
    ensureStudioServer: async () => ({ url: 'http://127.0.0.1:5555', stop: async () => { stopped = true; } }),
    closed: () => closed,
    stopped: () => stopped,
  };
}

describe('background staging recording', () => {
  it('opens the recorder page and returns the saved revision', async () => {
    const visited: string[] = [];
    const chrome = fakeChrome({ state: 'done', report: recordingReport }, visited);
    const report = await recordStagingInChrome({ runtime: runtime({ staging: { frameCount: 48, cameras: [], cuts: [] } }), shotPlanId: 'plan-1', dependencies: chrome });
    expect(report.revision.number).toBe(3);
    expect(visited).toEqual(['http://127.0.0.1:5555/record/staging/harbor-film/plan-1']);
    expect(chrome.closed()).toBe(true);
    expect(chrome.stopped()).toBe(true);
  });

  it('reports the recorder page failure with its own code', async () => {
    const chrome = fakeChrome({ state: 'failed', error: { code: 'CORE_STAGING_RECORDING_STALE', message: 'Changed while recording.' } }, []);
    await expect(recordStagingInChrome({ runtime: runtime({ staging: { frameCount: 48, cameras: [], cuts: [] } }), shotPlanId: 'plan-1', dependencies: chrome }))
      .rejects.toMatchObject({ code: 'CORE_STAGING_RECORDING_STALE' });
    expect(chrome.stopped()).toBe(true);
  });

  it('asks for the Studio Record button when Chrome cannot start', async () => {
    const chrome = fakeChrome(null, []);
    chrome.launchChrome = async () => { throw new Error('Chromium distribution "chrome" is not found'); };
    await expect(recordStagingInChrome({ runtime: runtime({ staging: { frameCount: 48, cameras: [], cuts: [] } }), shotPlanId: 'plan-1', dependencies: chrome }))
      .rejects.toMatchObject({ code: 'CLI_STAGING_CHROME_MISSING', suggestion: expect.stringContaining('press Record') });
    expect(chrome.stopped()).toBe(true);
  });

  it('refuses to record a plan without a staging before starting anything', async () => {
    const chrome = fakeChrome(null, []);
    await expect(recordStagingInChrome({ runtime: runtime(null), shotPlanId: 'plan-1', dependencies: chrome }))
      .rejects.toMatchObject({ code: 'CLI_STAGING_NOT_FOUND' });
    expect(chrome.stopped()).toBe(false);
  });

  it('reads --expected-version as new or a positive version', () => {
    expect(parseExpectedVersionFlag('new')).toBeNull();
    expect(parseExpectedVersionFlag('4')).toBe(4);
    expect(() => parseExpectedVersionFlag('0')).toThrow(expect.objectContaining({ code: 'CLI_STAGING_EXPECTED_VERSION_INVALID' }));
    expect(() => parseExpectedVersionFlag(undefined)).toThrow(expect.objectContaining({ code: 'CLI_STAGING_EXPECTED_VERSION_INVALID' }));
  });
});
