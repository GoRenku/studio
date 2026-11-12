import { describe, expect, it, vi } from 'vitest';
import { createProjectDataService } from '@gorenku/studio-core/server';
import { runShotPlanCommand } from './shot-plan-command.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';

vi.mock('@gorenku/studio-core/server', () => ({ createProjectDataService: vi.fn() }));
vi.mock('./studio-resource-event-command.js', () => ({ appendStudioResourceChangedEvent: vi.fn() }));

describe('Previs CLI', () => {
  it('F17: forwards registration flags and exact plan, while show remains read-only', async () => {
    const report = { project: { projectName: 'basilica', projectFolder: '/movie' },
      shotPlanId: 'plan_one', sourceDirectory: 'scenes/03/01-shot-plan/previs/source', revisions: [], resourceKeys: ['scene:plans'] };
    const readShotPlanPrevis = vi.fn(async () => report);
    const registerShotPlanPrevis = vi.fn(async () => report);
    vi.mocked(createProjectDataService).mockReturnValue({ readShotPlanPrevis, registerShotPlanPrevis } as never);
    const output: string[] = [];
    const io = { stdout: { log: (value: string) => output.push(value) }, stderr: { error: vi.fn() } };
    const flags = { project: 'basilica', shotPlan: 'plan_one' };
    await runShotPlanCommand({ input: ['previs', 'show'], flags, json: true, io });
    expect(readShotPlanPrevis).toHaveBeenCalledWith({ projectName: 'basilica', shotPlanId: 'plan_one', homeDir: undefined });
    expect(appendStudioResourceChangedEvent).not.toHaveBeenCalled();
    expect(JSON.parse(output[0]!)).toEqual(report);
    await runShotPlanCommand({ input: ['previs', 'register'], flags: { ...flags, sourceDirectory: 'tmp/candidate', render: 'tmp/previs.mp4', title: 'Approach' }, json: true, io });
    expect(registerShotPlanPrevis).toHaveBeenCalledWith({
      projectName: 'basilica', shotPlanId: 'plan_one', homeDir: undefined,
      sourceDirectory: 'tmp/candidate', renderPath: 'tmp/previs.mp4', title: 'Approach',
    });
    expect(appendStudioResourceChangedEvent).toHaveBeenCalledOnce();
  });
});
