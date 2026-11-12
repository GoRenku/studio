import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, writeScenarioSheets, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

const INVALID_CAST: RenkuCommandStep = {
  args: ['cast', 'validate', '--file', 'tmp/operations/cast-check.json', '--json'],
  files: { 'tmp/operations/cast-check.json': JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'nameless', handle: 'nameless' } }] }) },
};

function castApply(key: string, name: string): RenkuCommandStep {
  const file = `tmp/operations/cast-${key}.json`;
  return {
    args: ['cast', 'apply', '--file', file, '--json'],
    files: { [file]: JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key, handle: key, name } }] }) },
  };
}

describe('M. The agent\'s scripts', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;

  beforeAll(async () => {
    project = await createSmallProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  it('M2: a batch stops at a failed validate and runs nothing after it', async () => {
    const twin = await createLocalTwin(project);
    const steps = [INVALID_CAST, castApply('gil', 'Gil Marsh')];
    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps });
    await twin.run(steps.slice(0, 1));

    expect(report).toEqual({
      status: 'completed',
      results: [
        expect.objectContaining({ index: 0, outcome: 'failed', exitCode: 1, stderr: expect.stringContaining('"valid": false') }),
        { index: 1, args: steps[1]!.args, outcome: 'skipped' },
      ],
    });
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('M2: a batch keeps going after a failed validate when asked', async () => {
    const twin = await createLocalTwin(project);
    const steps = [INVALID_CAST, castApply('hal', 'Hal Reed')];
    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps, onFailure: 'continue' });
    const local = await twin.run(steps);

    expect(report).toMatchObject({
      status: 'completed',
      results: [{ index: 0, outcome: 'failed', exitCode: 1 }, { index: 1, outcome: 'succeeded', exitCode: 0 }],
    });
    expect(local.map((result) => result.exitCode)).toEqual([1, 0]);
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  // One upload call for all seven arrives with slice 2; here each sheet is uploaded on its own, then imported in one batch.
  it('M2: seven sheets import in one batch', async () => {
    const [harbor] = await runLocalRenkuJson<{ id: string }[]>(project.homeDir, ['location', 'list'], project.projectFolder);
    const sheets = await writeScenarioSheets(path.join(project.root, 'm2-sheets'), 7);
    const twin = await createLocalTwin(project);
    for (const sheet of sheets) {
      const bytes = await fs.readFile(sheet);
      const upload = await agent.call<{ uploadUrl: string }>('renku_upload', { fileName: path.basename(sheet), size: bytes.length });
      expect((await fetch(upload.uploadUrl, { method: 'PUT', body: bytes })).status).toBe(201);
      await fs.mkdir(path.join(twin.projectFolder, 'tmp', 'uploads'), { recursive: true });
      await fs.copyFile(sheet, path.join(twin.projectFolder, 'tmp', 'uploads', path.basename(sheet)));
    }
    const steps = sheets.map((sheet) => ({
      args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harbor!.id}`, '--source', `tmp/uploads/${path.basename(sheet)}`, '--json'],
    }));

    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps });
    const local = await twin.run(steps);

    expect(report).toMatchObject({ status: 'completed', results: steps.map((_, index) => ({ index, outcome: 'succeeded', exitCode: 0 })) });
    expect(local.every((result) => result.exitCode === 0)).toBe(true);
    expect(await compareProjects(project, twin)).toEqual([]);
    expect(agent.calls.slice(-1)).toEqual([{ tool: 'renku_command', input: { commands: steps } }]);
  });
});
