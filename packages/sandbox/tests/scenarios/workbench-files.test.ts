import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

describe('B. Workbench files and library files', () => {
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

  it('B4: a document sent as an inline file is applied as the local renku program applies it', async () => {
    const twin = await createLocalTwin(project);
    const step: RenkuCommandStep = {
      args: ['cast', 'apply', '--file', 'tmp/operations/cast-operations.json', '--json'],
      files: {
        'tmp/operations/cast-operations.json': JSON.stringify({
          kind: 'castOperations',
          operations: [
            { operation: 'castMember.add', castMember: { key: 'cora', handle: 'cora', name: 'Cora Vane', role: 'antagonist' } },
            { operation: 'castMember.add', castMember: { key: 'dev', handle: 'dev', name: 'Dev Marlow' } },
          ],
        }),
      },
    };

    const cloud = await agent.call<CommandBatchReport>('renku_command', { commands: [step] });
    const [local] = await twin.run([step]);

    expect(cloud).toMatchObject({ status: 'completed', results: [{ index: 0, outcome: 'succeeded', exitCode: 0 }] });
    expect(local!.exitCode).toBe(0);
    expect(await compareProjects(project, twin)).toEqual([]);
    expect(agent.calls).toHaveLength(1);
  });
});
