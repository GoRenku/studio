import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BusyState } from '../activity/busy-state.js';
import { checkBatchFiles, writeCommandFiles } from './command-files.js';
import type { CommandBatchReport } from './command-batch.js';
import { aiAppOfClient, CommandRuns, type CommandOutputPlan, type CommandRunContext } from './command-runs.js';
import { refusedCommandUseFor } from './refused-commands.js';

let root: string;
let fakeCli: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-command-'));
  fakeCli = path.join(root, 'fake-renku.mjs');
  await fs.writeFile(fakeCli, [
    "const args = process.argv.slice(2);",
    "if (args[0] === 'slow') await new Promise((resolve) => setTimeout(resolve, 400));",
    "if (args[0] === 'loud') process.stdout.write('é'.repeat(150_000));",
    "if (args[0] === 'complain') process.stderr.write('e'.repeat(2_000));",
    "if (args[0] === 'ai-app') process.stdout.write(String(process.env.RENKU_AI_APP));",
    "if (args[0] === 'link-then-wait') { process.stdout.write('{\"recorderUrl\":\"https://renku-cloud.test/record\"}\\n'); await new Promise((resolve) => setTimeout(resolve, 1_500)); }",
    "process.stdout.write(JSON.stringify(args));",
    "process.exitCode = args[0] === 'fail' ? 3 : 0;",
  ].join('\n'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const FOR_OTHER_APP: CommandRunContext = { aiApp: 'other' };

function plan(stdout: Partial<CommandOutputPlan['stdout']> = {}, stderrCharacters = 100_000): CommandOutputPlan {
  return { stdout: { inlineCharacters: 100_000, answerFile: null, saveAnswer: false, ...stdout }, stderrCharacters };
}

async function waitUntilCompleted(runs: CommandRuns, runId: string): Promise<CommandBatchReport> {
  let report = await runs.wait(runId);
  while (report.status === 'running') {
    report = await runs.wait(runId);
  }
  return report;
}

describe('renku_command runs', () => {
  it('passes arguments as text with no shell and reports exit codes', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const args = ['cast', 'list;rm -rf /', '$(whoami)', '"quoted"'];
    expect(await runs.runCommand(args, root, plan(), FOR_OTHER_APP)).toEqual({
      exitCode: 0,
      stdout: { kind: 'inline', text: JSON.stringify(args) },
      stderr: { kind: 'inline', text: '' },
    });
    expect(await runs.runCommand(['fail'], root, plan(), FOR_OTHER_APP)).toMatchObject({ exitCode: 3 });
  });

  it('F1: tells each command which AI app sent it, from the client name its session gave', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const answer = async (clientName: string | undefined) => (await runs.runCommand(['ai-app'], root, plan(), { aiApp: aiAppOfClient(clientName) })).stdout;

    expect(await answer('codex-mcp-client')).toEqual({ kind: 'inline', text: 'codex["ai-app"]' });
    expect(await answer('claude-code')).toEqual({ kind: 'inline', text: 'other["ai-app"]' });
    expect(await answer(undefined)).toEqual({ kind: 'inline', text: 'other["ai-app"]' });
    expect(process.env.RENKU_AI_APP).toBeUndefined();
  });

  it('H1: shows what the running command has printed so far while the batch runs', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState(), { waitMs: 50 });
    const runId = runs.startBatch(1, async (progress) => {
      const output = await runs.runCommand(['link-then-wait'], root, plan(), { aiApp: 'other', onStarted: (printed) => progress.commandStarted(0, printed) });
      progress.commandFinished();
      return [{ index: 0, args: [], outcome: 'succeeded' as const, exitCode: output.exitCode }];
    });
    let report = await runs.wait(runId);
    // Until the command prints, a running report has nothing to show.
    while (report.status === 'running' && !report.runningCommand) {
      expect(report).toEqual({ status: 'running', runId, finished: 0, total: 1 });
      report = await runs.wait(runId);
    }
    expect(report).toEqual({
      status: 'running', runId, finished: 0, total: 1,
      runningCommand: { index: 0, stdout: '{"recorderUrl":"https://renku-cloud.test/record"}\n' },
    });
    expect(await waitUntilCompleted(runs, runId)).toMatchObject({ status: 'completed', results: [{ exitCode: 0 }] });
  });

  it('keeps a whole batch under one run id, reports it while it runs and resumes it', async () => {
    const busy = new BusyState();
    const runs = new CommandRuns(fakeCli, busy, { waitMs: 20 });
    const runId = runs.startBatch(2, async (progress) => {
      const outputs = [];
      for (const args of [['slow'], ['fail']]) {
        outputs.push(await runs.runCommand(args, root, plan(), FOR_OTHER_APP));
        progress.commandFinished();
      }
      return outputs.map((output, index) => ({ index, args: [], outcome: output.exitCode === 0 ? 'succeeded' as const : 'failed' as const, exitCode: output.exitCode }));
    });
    expect(await runs.wait(runId)).toEqual({ status: 'running', runId, finished: 0, total: 2 });
    expect(busy.isBusy()).toBe(true);
    expect(await waitUntilCompleted(runs, runId)).toMatchObject({ status: 'completed', results: [{ exitCode: 0 }, { exitCode: 3 }] });
    expect(busy.isBusy()).toBe(false);
    await expect(runs.wait(runId)).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_RUN_NOT_FOUND' });
    await expect(new CommandRuns(fakeCli, busy).wait(runId)).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_RUN_LOST' });
  });

  it('reports a batch that failed to the call waiting for it', async () => {
    const busy = new BusyState();
    const runs = new CommandRuns(fakeCli, busy);
    const runId = runs.startBatch(1, async () => {
      throw new Error('broken');
    });
    await expect(runs.wait(runId)).rejects.toThrow('broken');
    expect(busy.isBusy()).toBe(false);
  });

  it('streams the exact bytes of stdout to the answer file once it passes the inline limit', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const answerFile = path.join(root, 'film', 'tmp', 'answers', 'run-1', '0.txt');
    const output = await runs.runCommand(['loud'], root, plan({ answerFile }), FOR_OTHER_APP);
    const expected = `${'é'.repeat(150_000)}${JSON.stringify(['loud'])}`;
    expect(output.stdout).toEqual({ kind: 'saved', characters: expected.length });
    expect(await fs.readFile(answerFile)).toEqual(Buffer.from(expected, 'utf8'));
  });

  it('saves a small answer when asked, and keeps an answer inline while it fits', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const answerFile = path.join(root, 'answers', '0.txt');
    expect((await runs.runCommand(['cast', 'list'], root, plan({ answerFile, saveAnswer: true }), FOR_OTHER_APP)).stdout).toEqual({ kind: 'saved', characters: 15 });
    expect(await fs.readFile(answerFile, 'utf8')).toBe('["cast","list"]');
    const inlineFile = path.join(root, 'answers', '1.txt');
    expect((await runs.runCommand(['cast', 'list'], root, plan({ answerFile: inlineFile }), FOR_OTHER_APP)).stdout).toEqual({ kind: 'inline', text: '["cast","list"]' });
    await expect(fs.stat(inlineFile)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('counts output past the limit when there is nowhere to keep it', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const output = await runs.runCommand(['complain'], root, plan({ inlineCharacters: 10 }, 1_000), FOR_OTHER_APP);
    expect(output.stdout).toEqual({ kind: 'overLimit', characters: JSON.stringify(['complain']).length });
    expect(output.stderr).toEqual({ kind: 'overLimit', characters: 2_000 });
  });
});

describe('renku_command refusals', () => {
  it.each([
    [['studio', 'start'], 'renku studio start'],
    [['--project', 'movie', 'generation', 'execute', '--file', 'tmp/x.json'], 'renku generation execute'],
    [['generation', 'recover'], 'renku generation recover'],
    [['init', '/home/renku'], 'renku init'],
    [['credentials', 'status'], 'renku credentials'],
    [['codex', 'permissions'], 'renku codex permissions'],
    [['update', 'skills'], 'renku update'],
    [['telemetry', 'enable'], 'renku telemetry enable'],
    [['telemetry', 'disable'], 'renku telemetry disable'],
    [['cast', 'list', '--storage-root', '/elsewhere'], '--storage-root'],
    [['cast', 'list', '--storage-root=/elsewhere'], '--storage-root'],
    [['cast', 'apply', '--file', '-'], '--file -'],
    [['cast', 'apply', '--file=-'], '--file -'],
  ])('A7: refuses %j with its reason', (args, name) => {
    const refusal = refusedCommandUseFor(args);
    expect(refusal?.name).toBe(name);
    expect(refusal?.reason.length).toBeGreaterThan(20);
  });

  it.each([
    [['studio', 'current', '--json']],
    [['cast', 'list', '--json']],
    [['telemetry', 'status']],
    [['generation', 'preview', 'show', '--file', 'tmp/x.json']],
  ])('allows %j', (args) => {
    expect(refusedCommandUseFor(args)).toBeUndefined();
  });
});

describe('renku_command files', () => {
  it('checks a batch\'s files before writing: paths under tmp/ only, 5 MB in total', () => {
    expect(() => checkBatchFiles([{ 'tmp/operations/a.json': '{}' }, { 'tmp/b.json': '{}' }])).not.toThrow();
    for (const outside of ['cast/ada.md', 'tmp/../cast/ada.md', '../escape.json', '/etc/passwd', 'tmp', 'tmp/', 'tmp\\x.json']) {
      expect(() => checkBatchFiles([{ [outside]: 'x' }]), outside).toThrow(expect.objectContaining({ code: 'SANDBOX_COMMAND_FILE_OUTSIDE_TMP' }));
    }
    const half = 'x'.repeat(2.5 * 1024 ** 2);
    expect(() => checkBatchFiles([{ 'tmp/a.txt': half }, { 'tmp/b.txt': `${half}x` }])).toThrow(expect.objectContaining({ code: 'SANDBOX_COMMAND_INPUT_INVALID' }));
  });

  it('writes one command\'s text files into its project', async () => {
    const project = { projectName: 'film', projectFolder: path.join(root, 'film') };
    await writeCommandFiles(project, { 'tmp/operations/cast-operations.json': '{"operations":[]}' });
    expect(await fs.readFile(path.join(root, 'film', 'tmp', 'operations', 'cast-operations.json'), 'utf8')).toBe('{"operations":[]}');
  });
});
