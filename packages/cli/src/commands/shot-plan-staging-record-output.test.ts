import { expect, it, vi } from 'vitest';
import { createProjectDataService, currentRenkuEdition } from '@gorenku/studio-core/server';
import { runShotPlanCommand } from './shot-plan-command.js';
import { recordStagingInBrowser } from './staging-recording/browser-recording.js';
import { recordStagingInChrome } from './staging-recording/chrome-recording.js';

vi.mock('@gorenku/studio-core/server', () => ({ createProjectDataService: vi.fn(), currentRenkuEdition: vi.fn(() => 'local') }));
vi.mock('./staging-recording/browser-recording.js', () => ({ recordStagingInBrowser: vi.fn() }));
vi.mock('./staging-recording/chrome-recording.js', () => ({ recordStagingInChrome: vi.fn() }));
vi.mock('./studio-resource-event-command.js', () => ({ appendStudioResourceChangedEvent: vi.fn() }));

const coverageVideo = (id: string) => ({ id, cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, assetFileId: `file_${id}` });

it.each([
  [[], 'Recorded Previs revision 2 (rev_2): cut only'],
  [[coverageVideo('previs_coverage_a')], 'Recorded Previs revision 2 (rev_2): edit and 1 coverage video'],
  [[coverageVideo('previs_coverage_a'), coverageVideo('previs_coverage_b')], 'Recorded Previs revision 2 (rev_2): edit and 2 coverage videos'],
])('states how many coverage videos a recording saved beside the cut', async (coverageVideos, line) => {
  vi.mocked(createProjectDataService).mockReturnValue({} as never);
  vi.mocked(recordStagingInChrome).mockResolvedValue({
    project: { id: 'project', projectName: 'urban-basilica' }, shotPlanId: 'shot_plan_krezghua', segmentCount: 6, cueCount: 12, resourceKeys: [],
    revision: { id: 'rev_2', number: 2, assetFileId: 'file_cut', renderPath: 'previs/renders/r002.mp4', sourceDirectory: 'previs/source/r002', coverageVideos },
  });
  const output: string[] = [];
  const io = { stdout: { log: (value: string) => output.push(value) }, stderr: { error: vi.fn() } };
  await runShotPlanCommand({ input: ['staging', 'record'], flags: { project: 'urban-basilica', shotPlan: 'shot_plan_krezghua' }, json: false, io });
  expect(output).toEqual([line]);
});

it('H1: records in the person\'s browser in Renku Cloud and in background Chrome locally', async () => {
  vi.mocked(createProjectDataService).mockReturnValue({} as never);
  const io = { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } };
  const record = () => runShotPlanCommand({ input: ['staging', 'record'], flags: { project: 'harbor-film', shotPlan: 'plan-1' }, json: true, io });
  vi.mocked(recordStagingInChrome).mockClear();
  vi.mocked(currentRenkuEdition).mockReturnValue('cloud');
  vi.mocked(recordStagingInBrowser).mockResolvedValue({} as never);
  await record();
  expect(recordStagingInBrowser).toHaveBeenCalledWith(expect.objectContaining({ shotPlanId: 'plan-1' }));
  expect(recordStagingInChrome).not.toHaveBeenCalled();

  vi.mocked(recordStagingInBrowser).mockClear();
  vi.mocked(currentRenkuEdition).mockReturnValue('local');
  vi.mocked(recordStagingInChrome).mockResolvedValue({} as never);
  await record();
  expect(recordStagingInChrome).toHaveBeenCalledWith(expect.objectContaining({ shotPlanId: 'plan-1' }));
  expect(recordStagingInBrowser).not.toHaveBeenCalled();
});
