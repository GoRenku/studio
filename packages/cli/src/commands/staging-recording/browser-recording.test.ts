import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalCoreHost, installProcessCoreHost, type ProjectDataService } from '@gorenku/studio-core/server';
import { recordStagingInBrowser, type BrowserRecordingDependencies } from './browser-recording.js';

const PUBLIC_ORIGIN = 'https://renku-cloud.test';

const savedRecording = {
  project: { id: 'project_harbor', projectName: 'harbor-film' },
  shotPlanId: 'plan-1',
  revision: { id: 'previs_revision_1', number: 3, assetFileId: 'asset_file_1', renderPath: 'scenes/01/previs.mp4', sourceDirectory: 'scenes/01/r003', coverageVideos: [] },
  segmentCount: 2,
  cueCount: 5,
  resourceKeys: [],
};

/** A runtime whose project holds a staging; the page's saved recording appears after `savedAfterPolls` reads. */
function runtime(input: { staging: unknown; savedAfterPolls?: number; json?: boolean }) {
  let polls = 0;
  const readShotPlanStagingRecordingReport = vi.fn(async () => {
    polls += 1;
    return input.savedAfterPolls !== undefined && polls > input.savedAfterPolls ? savedRecording : null;
  });
  return {
    projectName: 'harbor-film',
    json: input.json ?? true,
    io: { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } },
    projectDataService: {
      readShotPlanStaging: vi.fn(async () => ({ staging: input.staging, resolvedHash: 'hash' })),
      readShotPlanStagingRecordingReport,
    } as unknown as ProjectDataService,
  };
}

/** A clock that moves only when the recording waits. */
function fakeClock(start = Date.parse('2026-11-12T10:00:00.000Z')): BrowserRecordingDependencies & { waited: () => number } {
  let now = start;
  return {
    now: () => now,
    sleep: async (milliseconds) => { now += milliseconds; },
    waited: () => now - start,
  };
}

describe('staging recording in the person\'s browser', () => {
  beforeEach(() => {
    installProcessCoreHost({ ...createLocalCoreHost(), edition: { kind: 'cloud', publicOrigin: PUBLIC_ORIGIN } });
  });

  afterEach(() => {
    installProcessCoreHost(createLocalCoreHost());
  });

  it('H1: prints the recorder link, then answers with the recording the page saved', async () => {
    const clock = fakeClock();
    const cloud = runtime({ staging: { staging: { frameCount: 48, cameras: [], cuts: [] } }, savedAfterPolls: 2 });

    const report = await recordStagingInBrowser({ runtime: cloud, shotPlanId: 'plan-1', dependencies: clock });

    expect(report).toEqual(savedRecording);
    expect(cloud.io.stdout.log.mock.calls).toEqual([[JSON.stringify({ recorderUrl: `${PUBLIC_ORIGIN}/record/staging/harbor-film/plan-1` })]]);
    expect(cloud.projectDataService.readShotPlanStagingRecordingReport).toHaveBeenCalledTimes(3);
    expect(cloud.projectDataService.readShotPlanStagingRecordingReport).toHaveBeenCalledWith({
      projectName: 'harbor-film', homeDir: undefined, shotPlanId: 'plan-1', since: '2026-11-12T10:00:00.000Z',
    });
  });

  it('H1: gives up after today\'s recording timeout when no recording is saved', async () => {
    const clock = fakeClock();
    const cloud = runtime({ staging: { staging: { frameCount: 48, cameras: [], cuts: [] } } });

    await expect(recordStagingInBrowser({ runtime: cloud, shotPlanId: 'plan-1', dependencies: clock }))
      .rejects.toMatchObject({ code: 'CLI_STAGING_RECORDING_TIMEOUT', suggestion: expect.stringContaining('--revision latest') });
    expect(clock.waited()).toBe(120_000);
  });

  it('says where to record in words when the answer is not JSON', async () => {
    const cloud = runtime({ staging: { staging: { frameCount: 48, cameras: [], cuts: [] } }, savedAfterPolls: 0, json: false });

    await recordStagingInBrowser({ runtime: cloud, shotPlanId: 'plan-1', dependencies: fakeClock() });

    expect(cloud.io.stdout.log).toHaveBeenCalledWith(expect.stringContaining(`Open ${PUBLIC_ORIGIN}/record/staging/harbor-film/plan-1 in Google Chrome`));
  });

  it('refuses a plan without a staging before handing out a link', async () => {
    const cloud = runtime({ staging: null });

    await expect(recordStagingInBrowser({ runtime: cloud, shotPlanId: 'plan-1', dependencies: fakeClock() }))
      .rejects.toMatchObject({ code: 'CLI_STAGING_NOT_FOUND' });
    expect(cloud.io.stdout.log).not.toHaveBeenCalled();
  });
});
