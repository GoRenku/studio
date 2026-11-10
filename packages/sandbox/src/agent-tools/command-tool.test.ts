import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BusyState } from '../activity/busy-state.js';
import { writeCommandFiles } from './command-files.js';
import { CommandRuns } from './command-runs.js';
import { refusedFamilyFor } from './refused-commands.js';

let root: string;
let fakeCli: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-command-'));
  fakeCli = path.join(root, 'fake-renku.mjs');
  await fs.writeFile(fakeCli, [
    "const args = process.argv.slice(2);",
    "if (args[0] === 'slow') await new Promise((resolve) => setTimeout(resolve, 400));",
    "if (args[0] === 'loud') process.stdout.write('x'.repeat(150_000));",
    "process.stdout.write(JSON.stringify(args));",
    "process.exitCode = args[0] === 'fail' ? 3 : 0;",
  ].join('\n'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('renku_command runs', () => {
  it('passes arguments as text with no shell', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    const report = await runs.wait(runs.start(['cast', 'list;rm -rf /', '$(whoami)', '"quoted"'], root));
    expect(report).toEqual({ status: 'completed', exitCode: 0, stdout: JSON.stringify(['cast', 'list;rm -rf /', '$(whoami)', '"quoted"']), stderr: '' });
  });

  it('reports exit codes, returns a run id for long commands and resumes it', async () => {
    const busy = new BusyState();
    const runs = new CommandRuns(fakeCli, busy);
    expect(await runs.wait(runs.start(['fail'], root))).toMatchObject({ status: 'completed', exitCode: 3 });
    const runId = runs.start(['slow'], root);
    expect(await runs.wait(runId, 20)).toEqual({ status: 'running', runId });
    expect(busy.isBusy()).toBe(true);
    expect(await runs.wait(runId)).toMatchObject({ status: 'completed', exitCode: 0 });
    expect(busy.isBusy()).toBe(false);
    await expect(runs.wait(runId)).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_RUN_NOT_FOUND' });
    await expect(new CommandRuns(fakeCli, busy).wait(runId)).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_RUN_LOST' });
  });

  it('refuses output over the limit with a narrower-command suggestion', async () => {
    const runs = new CommandRuns(fakeCli, new BusyState());
    await expect(runs.wait(runs.start(['loud'], root))).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_OUTPUT_TOO_LARGE' });
  });
});

describe('renku_command refusals', () => {
  it.each([
    [['studio', 'start']],
    [['--project', 'movie', 'generation', 'execute', '--file', 'tmp/x.json']],
    [['init', '/home/renku']],
    [['credentials', 'status']],
    [['codex', 'permissions']],
  ])('refuses %j', (args) => {
    expect(refusedFamilyFor(args)).toBeDefined();
  });

  it.each([
    [['studio', 'current', '--json']],
    [['cast', 'list', '--json']],
    [['generation', 'preview', 'show', '--file', 'tmp/x.json']],
  ])('allows %j', (args) => {
    expect(refusedFamilyFor(args)).toBeUndefined();
  });
});

describe('renku_command files', () => {
  it('writes text files under tmp/ and refuses anything else', async () => {
    const project = { projectName: 'film', projectFolder: path.join(root, 'film') };
    await writeCommandFiles(project, { 'tmp/operations/cast-operations.json': '{"operations":[]}' });
    expect(await fs.readFile(path.join(root, 'film', 'tmp', 'operations', 'cast-operations.json'), 'utf8')).toBe('{"operations":[]}');
    for (const outside of ['cast/ada.md', 'tmp/../cast/ada.md', '../escape.json', '/etc/passwd', 'tmp']) {
      await expect(writeCommandFiles(project, { [outside]: 'x' })).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_FILE_OUTSIDE_TMP' });
    }
    await expect(writeCommandFiles(project, { 'tmp/big.txt': 'x'.repeat(5 * 1024 ** 2 + 1) })).rejects.toMatchObject({ code: 'SANDBOX_COMMAND_INPUT_INVALID' });
  });
});
