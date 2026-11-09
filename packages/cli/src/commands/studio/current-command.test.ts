import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStudioCoordinationService } from '@gorenku/studio-core/server';
import { runStudioCurrentCommand } from './current-command.js';

vi.mock('@gorenku/studio-core/server', () => ({
  createStudioCoordinationService: vi.fn(),
}));

describe('studio current command', () => {
  const readStudioCurrent = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createStudioCoordinationService).mockReturnValue({
      readStudioCurrent,
    } as never);
  });

  it('includes the Screenplay focus in the human-readable summary', async () => {
    readStudioCurrent.mockResolvedValue({
      studio: { running: true },
      project: {
        id: 'project_test',
        name: 'constantinople',
        title: 'Constantinople',
      },
      selection: { type: 'screenplay' },
      context: {
        kind: 'screenplay',
        projectTitle: 'Constantinople',
        scenes: [],
      },
      pendingRequest: null,
      warnings: [],
    });
    const stdout: string[] = [];

    const exitCode = await runStudioCurrentCommand({
      input: ['current'],
      json: false,
      io: captureIo(stdout),
      homeDir: '/tmp/home',
    });

    expect(exitCode).toBe(0);
    expect(stdout).toEqual([
      'Current Studio project: constantinople',
      'Focus: Screenplay',
    ]);
  });

  it('names the Previs video Studio is showing', async () => {
    readStudioCurrent.mockResolvedValue({
      studio: { running: true },
      project: { id: 'project_test', name: 'urban-basilica', title: 'Urban Basilica' },
      selection: {
        type: 'scene', id: 'scene_02', sceneTab: 'shotPlans', shotPlanId: 'shot_plan_krezghua', shotPlanTab: 'previs',
        previsRevisionId: 'rev_2', previsCoverageVideoId: 'previs_coverage_9w2k4h7q',
      },
      context: {
        kind: 'scene', id: 'scene_02', title: 'The Gun and the Treasury', parentSections: [], sceneTab: { id: 'shotPlans', label: 'Shot Plans' },
        previsVideo: {
          shotPlanId: 'shot_plan_krezghua', revisionId: 'rev_2', revisionNumber: 2,
          coverageVideoId: 'previs_coverage_9w2k4h7q', name: 'Revision 2 · Loukas close 24.0–30.0 s',
        },
      },
      pendingRequest: null,
      warnings: [],
    });
    const stdout: string[] = [];

    await runStudioCurrentCommand({ input: ['current'], json: false, io: captureIo(stdout), homeDir: '/tmp/home' });

    expect(stdout).toEqual([
      'Current Studio project: urban-basilica',
      'Focus: Scene The Gun and the Treasury > Shot Plans',
      'Previs video: Revision 2 · Loukas close 24.0–30.0 s',
    ]);
  });
});

function captureIo(stdout: string[]) {
  return {
    stdout: { log: (message: string) => stdout.push(message) },
    stderr: { error: () => undefined },
  };
}
