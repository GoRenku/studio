import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandRunReport } from '../../src/agent-tools/command-runs.js';
import { connectCloudAgent, type AgentClientName } from './harness/cloud-agent.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { createLocalTwin } from './harness/parity.js';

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
        const cloud = await agent.call<CommandRunReport>('renku_command', { args });
        const [local] = await twin.run([{ args }]);
        expect(cloud).toEqual({ status: 'completed', exitCode: local!.exitCode, stdout: local!.stdout, stderr: local!.stderr });
      }
      expect(agent.calls).toHaveLength(commands.length);
    } finally {
      await agent.close();
    }
  });
});
