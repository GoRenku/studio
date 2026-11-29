import { describe, expect, it } from 'vitest';
import type { CommandResult } from '../commands/command-batch.js';
import { CommandRuns } from './command-runs.js';

const done = (index: number): CommandResult => ({ index, args: ['about'], outcome: 'succeeded', exitCode: 0, stdout: `answer ${index}\n` });

function later<T>(value: T, ms: number): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

describe('renku_command runs in the AccountObject', () => {
  it('A2: a batch held past the wait returns a run id, and passing it back returns the same answer', async () => {
    const runs = new CommandRuns({ waitMs: 20 });
    const runId = runs.start(2, async (progress) => {
      const first = await later(done(0), 60);
      progress.finished(1);
      const second = await later(done(1), 60);
      progress.finished(1);
      return [first, second];
    });
    expect(await runs.wait(runId)).toEqual({ status: 'running', runId, finished: 0, total: 2 });
    let report = await runs.wait(runId);
    while (report.status === 'running') report = await runs.wait(runId);
    expect(report).toEqual({ status: 'completed', results: [done(0), done(1)] });
    await expect(runs.wait(runId)).rejects.toMatchObject({ code: 'CLOUD_COMMAND_RUN_NOT_FOUND' });
    await expect(new CommandRuns().wait(runId)).rejects.toMatchObject({ code: 'CLOUD_COMMAND_RUN_LOST' });
  });

  it('H1: shows what the running command has printed so far while the batch runs', async () => {
    const runs = new CommandRuns({ waitMs: 20 });
    let printed = '';
    const runId = runs.start(1, async (progress) => {
      progress.running(async () => ({ index: 0, stdout: printed }));
      await later(null, 40);
      printed = '{"recorderUrl":"https://renku-cloud.test/record"}\n';
      await later(null, 80);
      progress.running(null);
      progress.finished(1);
      return [done(0)];
    });
    // Until the command prints, a running report has nothing to show.
    expect(await runs.wait(runId)).toEqual({ status: 'running', runId, finished: 0, total: 1 });
    expect(await runs.wait(runId)).toEqual({ status: 'running', runId, finished: 0, total: 1, runningCommand: { index: 0, stdout: printed } });
    let report = await runs.wait(runId);
    while (report.status === 'running') report = await runs.wait(runId);
    expect(report).toMatchObject({ status: 'completed' });
  });

  it('reports a batch that failed to the call waiting for it', async () => {
    const runs = new CommandRuns();
    const runId = runs.start(1, async () => {
      throw new Error('broken');
    });
    await expect(runs.wait(runId)).rejects.toThrow('broken');
  });
});
