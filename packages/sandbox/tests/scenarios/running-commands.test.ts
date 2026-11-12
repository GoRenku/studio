import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type AgentClientName, type CloudAgent } from './harness/cloud-agent.js';
import { createFeatureProject, createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenku, runLocalRenkuToFile, type LocalRenkuResult } from './harness/local-renku.js';
import { compareProjects, createLocalTwin } from './harness/parity.js';

const ANSWER_PATH = /^tmp\/answers\/[0-9a-f]{8}-\d+\/\d+\.txt$/;

function completedResults(report: CommandBatchReport): CommandResult[] {
  if (report.status !== 'completed') {
    throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
  }
  return report.results;
}

function savedAnswer(result: CommandResult | undefined): NonNullable<CommandResult['answer']> {
  if (!result?.answer) {
    throw new Error(`Expected a saved answer, got ${JSON.stringify(result)}`);
  }
  return result.answer;
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url);
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
}

describe('A. Running commands', () => {
  let project: ScenarioProject;

  beforeAll(async () => {
    project = await createSmallProject();
  });

  afterAll(async () => {
    await project?.close();
  });

  it.each<AgentClientName>(['codex-mcp-client', 'claude-code'])("A1: a command's answer matches the local renku program (%s)", async (clientName) => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName });
    try {
      const twin = await createLocalTwin(project);
      const commands = [
        ['cast', 'list', '--json'],
        ['location', 'list', '--json'],
        ['screenplay', 'show', '--json'],
        ['cast', 'show', 'cast_missing', '--json'],
      ];
      for (const args of commands) {
        const cloud = await agent.call<CommandBatchReport>('renku_command', { commands: [{ args }] });
        const [local] = await twin.run([{ args }]);
        expect(cloud).toEqual({
          status: 'completed',
          results: [{ index: 0, args, outcome: local!.exitCode === 0 ? 'succeeded' : 'failed', exitCode: local!.exitCode, stdout: local!.stdout, stderr: local!.stderr }],
        });
      }
      expect(agent.calls).toHaveLength(commands.length);
    } finally {
      await agent.close();
    }
  });

  it('A2: a batch held past the wait returns a run id, and passing it back returns the same answer', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code', commandWaitMs: 1 });
    try {
      const args = ['screenplay', 'show', '--json'];
      const first = await agent.call<CommandBatchReport>('renku_command', { commands: [{ args }] });
      if (first.status !== 'running') {
        throw new Error(`Expected a running batch, got ${JSON.stringify(first)}`);
      }
      expect(first).toEqual({ status: 'running', runId: expect.stringMatching(/^[0-9a-f]{8}-\d+$/), finished: 0, total: 1 });
      let report: CommandBatchReport = first;
      while (report.status === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 50));
        report = await agent.call<CommandBatchReport>('renku_command', { runId: first.runId });
      }
      const local = await runLocalRenku(project.homeDir, args, project.projectFolder);
      expect(report).toEqual({ status: 'completed', results: [{ index: 0, args, outcome: 'succeeded', exitCode: 0, stdout: local.stdout, stderr: local.stderr }] });
      expect(await agent.callForError('renku_command', { runId: first.runId })).toMatchObject({ code: 'SANDBOX_COMMAND_RUN_NOT_FOUND' });
    } finally {
      await agent.close();
    }
  });

  it('A3: a batch of different commands returns each answer, in order, in one call', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'codex-mcp-client' });
    try {
      const commands = [
        ['cast', 'list', '--json'],
        ['screenplay', 'show', '--json'],
        ['location', 'list', '--json'],
        ['prop', 'list', '--json'],
      ];
      const results = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })) }));
      const local: LocalRenkuResult[] = [];
      for (const args of commands) {
        local.push(await runLocalRenku(project.homeDir, args, project.projectFolder));
      }
      expect(results).toEqual(commands.map((args, index) => ({ index, args, outcome: 'succeeded', exitCode: 0, stdout: local[index]!.stdout, stderr: local[index]!.stderr })));
      expect(agent.calls).toHaveLength(1);
    } finally {
      await agent.close();
    }
  });

  it('A3: a command whose project does not exist fails in its place, after the answers before it', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    try {
      const commands = [['cast', 'list', '--json'], ['cast', 'list', '--project', 'no-such-film', '--json'], ['location', 'list', '--json']];
      const results = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })) }));
      expect(results).toEqual([
        expect.objectContaining({ index: 0, outcome: 'succeeded', exitCode: 0 }),
        { index: 1, args: commands[1], outcome: 'failed', stderr: expect.any(String) },
        { index: 2, args: commands[2], outcome: 'skipped' },
      ]);
      expect(JSON.parse(results[1]!.stderr!)).toMatchObject({ error: { code: 'SANDBOX_PROJECT_NOT_FOUND' } });
    } finally {
      await agent.close();
    }
  });

  it('A5: a saved answer, downloaded and filtered on the agent\'s computer, equals the local renku output filtered the same way', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    try {
      const args = ['screenplay', 'show', '--json'];
      const [result] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args }], saveAnswers: true }));
      expect(result).toMatchObject({ outcome: 'succeeded', exitCode: 0, stderr: '' });
      expect(result!.stdout).toBeUndefined();
      // The same filter as `renku screenplay show --json | jq '[.scenes[] | {id, heading}]'`, written in Node so no jq install is assumed.
      const keepIdsAndHeadings = (answer: string) => (JSON.parse(answer) as { scenes: { id: string; heading: unknown }[] }).scenes.map(({ id, heading }) => ({ id, heading }));
      const local = await runLocalRenku(project.homeDir, args, project.projectFolder);
      const filtered = keepIdsAndHeadings((await download(savedAnswer(result).url)).toString('utf8'));
      expect(filtered).toHaveLength(3);
      expect(filtered).toEqual(keepIdsAndHeadings(local.stdout));
    } finally {
      await agent.close();
    }
  });

  it('A6: every saved answer is byte-identical to the local renku output redirected to a file', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'codex-mcp-client' });
    try {
      const commands = [['cast', 'list', '--json'], ['screenplay', 'show', '--json'], ['location', 'list', '--json']];
      const results = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })), saveAnswers: true }));
      for (const [index, args] of commands.entries()) {
        const answer = savedAnswer(results[index]);
        expect(answer.path).toMatch(ANSWER_PATH);
        expect(answer.path.endsWith(`/${index}.txt`)).toBe(true);
        const redirect = path.join(project.root, `a6-local-${index}.txt`);
        expect(await runLocalRenkuToFile(project.homeDir, args, project.projectFolder, redirect)).toBe(0);
        const downloaded = await download(answer.url);
        expect(downloaded).toEqual(await fs.readFile(redirect));
        expect(await fs.readFile(path.join(project.projectFolder, answer.path))).toEqual(downloaded);
        expect(answer.characters).toBe(downloaded.toString('utf8').length);
      }
    } finally {
      await agent.close();
    }
  });

  it('A7: each refused command and flag is refused with its reason, and a batch holding one runs nothing', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    try {
      const refused = [
        ['studio', 'start'],
        ['studio', 'stop'],
        ['init', '/home/renku/movies'],
        ['credentials', 'status', '--json'],
        ['codex', 'permissions', 'status'],
        ['update'],
        ['generation', 'execute', '--file', 'tmp/request.json'],
        ['generation', 'recover', '--request-id', 'r1'],
        ['telemetry', 'enable'],
        ['telemetry', 'disable'],
        ['cast', 'list', '--storage-root', '/elsewhere', '--json'],
        ['cast', 'apply', '--file', '-', '--json'],
      ];
      for (const args of refused) {
        const error = await agent.callForError('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }, { args }] });
        expect(error, args.join(' ')).toMatchObject({ code: 'SANDBOX_COMMAND_NOT_AVAILABLE', message: expect.stringContaining('commands[1]'), suggestion: expect.any(String) });
        expect(error.issues, args.join(' ')).toEqual([expect.objectContaining({ location: { path: ['commands', '1', 'args'] }, suggestion: error.suggestion })]);
      }

      const twin = await createLocalTwin(project);
      const error = await agent.callForError('renku_command', {
        commands: [
          {
            args: ['cast', 'apply', '--file', 'tmp/operations/cast-operations.json', '--json'],
            files: { 'tmp/operations/cast-operations.json': JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'fay', handle: 'fay', name: 'Fay Lune' } }] }) },
          },
          { args: ['telemetry', 'enable'] },
        ],
      });
      expect(error).toMatchObject({ code: 'SANDBOX_COMMAND_NOT_AVAILABLE', message: expect.stringContaining('commands[1] (renku telemetry enable)') });
      expect(await compareProjects(project, twin)).toEqual([]);
    } finally {
      await agent.close();
    }
  });

  it('A4: an answer past the shared inline budget with no project to keep it in still fails, naming the command', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    try {
      completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args: ['project', 'close', '--json'] }] }));
      // The help text grows with the commands, so count how many help answers fit in the batch's 100,000.
      const helpCharacters = (await runLocalRenku(project.homeDir, ['--help'], project.projectFolder)).stdout.length;
      const firstOver = Math.floor(100_000 / helpCharacters);
      const error = await agent.callForError('renku_command', { commands: Array.from({ length: firstOver + 1 }, () => ({ args: ['--help'] })) });
      expect(error).toMatchObject({ code: 'SANDBOX_COMMAND_OUTPUT_TOO_LARGE', message: expect.stringContaining(`commands[${firstOver}]`) });
    } finally {
      completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args: ['project', 'open', project.projectName, '--json'] }] }));
      await agent.close();
    }
  });
});

describe('A. Running commands on a feature film', () => {
  let feature: ScenarioProject;
  let agent: CloudAgent;

  beforeAll(async () => {
    feature = await createFeatureProject();
    agent = await connectCloudAgent({ homeDir: feature.homeDir, clientName: 'codex-mcp-client' });
  });

  afterAll(async () => {
    await agent?.close();
    await feature?.close();
  });

  it('A4: screenplay show for 200 Scenes is over the inline budget and comes back as a file identical to the local output', async () => {
    const args = ['screenplay', 'show', '--json'];
    const [result] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args }] }));
    expect(result).toMatchObject({ index: 0, args, outcome: 'succeeded', exitCode: 0, stderr: '' });
    expect(result!.stdout).toBeUndefined();
    const answer = savedAnswer(result);
    expect(answer).toEqual({ path: expect.stringMatching(ANSWER_PATH), url: expect.any(String), expiresAt: expect.any(String), characters: expect.any(Number) });
    expect(answer.characters).toBeGreaterThan(100_000);
    const redirect = path.join(feature.root, 'a4-local.txt');
    expect(await runLocalRenkuToFile(feature.homeDir, args, feature.projectFolder, redirect)).toBe(0);
    expect(await download(answer.url)).toEqual(await fs.readFile(redirect));
  });
});
