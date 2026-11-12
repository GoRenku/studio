import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenku, runLocalRenkuJson } from './harness/local-renku.js';
import { createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

const REVIEWS = 'tmp/operations/media-generation';
const ENVELOPE = ['project', 'purpose', 'target', 'valid', 'warnings'];

/** The generation commands most looped over one item at a time take several targets or request files in one command. */
describe('A and F. Generation context and requests in lists', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let castIds: string[];

  beforeAll(async () => {
    project = await createSmallProject();
    const cast = await runLocalRenkuJson<{ id: string; handle: string }[]>(project.homeDir, ['cast', 'list'], project.projectFolder);
    castIds = ['ada', 'ben'].map((handle) => cast.find((member) => member.handle === handle)!.id);
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  it('A3: one call lists the context sections and reads two Cast Members\' chosen sections, in order, as the local renku program does', async () => {
    const targets = castIds.flatMap((id) => ['--target', `cast:${id}`]);
    const commands = [
      ['generation', 'context', '--list-sections', '--json'],
      ['generation', 'context', '--purpose', 'cast.profile', ...targets, '--section', 'target-context', '--section', 'media', '--json'],
      ['generation', 'context', '--purpose', 'cast.profile', ...targets, '--section', 'target-context'],
    ];
    const calls = agent.calls.length;

    const results = await runInCloud(agent, commands.map((args) => ({ args })));

    for (const [index, args] of commands.entries()) {
      expect(results[index]).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      expect(results[index]!.stdout).toBe(await localStdout(args));
    }
    const { sections } = JSON.parse(results[0]!.stdout!) as { sections: { name: string; reportKeys: string[] }[] };
    expect(sections).toEqual(expect.arrayContaining([
      { name: 'target-context', reportKeys: ['targetContext'] },
      { name: 'media', reportKeys: ['assetFiles'] },
    ]));
    const { contexts } = JSON.parse(results[1]!.stdout!) as { contexts: Record<string, unknown>[] };
    expect(contexts.map((context) => context.target)).toEqual(castIds.map((id) => ({ kind: 'castMember', id })));
    for (const context of contexts) {
      expect(Object.keys(context).sort()).toEqual([...ENVELOPE, 'assetFiles', 'targetContext'].sort());
    }
    const text = results[2]!.stdout!;
    expect(text.match(/^# Context \d+$/gmu)).toEqual(['# Context 1', '# Context 2']);
    expect(text).toContain('## Target Context');
    expect(text).not.toContain('## Workflow Policy');
    expect(agent.calls.slice(calls).map((call) => call.tool)).toEqual(['renku_command']);
  });

  it('F9: a round\'s twelve candidate requests validate in one command and estimate in another, in one call, with the local answers', async () => {
    const reviews = Array.from({ length: 12 }, (_, index) => `${REVIEWS}/candidate-${index + 1}.json`);
    const files = Object.fromEntries(reviews.map((review, index) => [review, JSON.stringify({
      provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: `Candidate ${index + 1} on the quay`,
      request: { prompt: `Candidate ${index + 1} on the quay`, num_images: index % 2 + 1 },
    })]));
    const fileFlags = reviews.flatMap((review) => ['--file', review]);
    const steps: RenkuCommandStep[] = [
      { args: ['generation', 'validate', ...fileFlags, '--json'], files },
      { args: ['generation', 'estimate', ...fileFlags, '--json'] },
    ];
    const twin = await createLocalTwin(project);
    const calls = agent.calls.length;

    const [validated, estimated] = await inCloudEdition(() => runInCloud(agent, steps));
    const local = await twin.run(steps);

    expect(validated).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(estimated).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect([validated!.stdout, estimated!.stdout]).toEqual(local.map((result) => result.stdout));
    expect((JSON.parse(validated!.stdout!) as { results: unknown[] }).results).toEqual(reviews.map((review) => expect.objectContaining({
      review, valid: true, provider: 'acme', model: 'image-basic',
    })));
    expect((JSON.parse(estimated!.stdout!) as { results: unknown[] }).results).toEqual(reviews.map((review, index) => expect.objectContaining({
      review, state: 'computed', amountUsd: 0.02 * (index % 2 + 1),
    })));
    expect(agent.calls.slice(calls).map((call) => call.tool)).toEqual(['renku_command']);
  });

  async function localStdout(args: string[]): Promise<string> {
    const local = await runLocalRenku(project.homeDir, args, project.projectFolder);
    expect(local.exitCode, local.stderr).toBe(0);
    return local.stdout;
  }
});

async function runInCloud(agent: CloudAgent, commands: RenkuCommandStep[]): Promise<CommandResult[]> {
  const report = await agent.call<CommandBatchReport>('renku_command', { commands });
  if (report.status !== 'completed') {
    throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
  }
  return report.results;
}

/** The sandbox sets RENKU_EDITION=cloud for every process it starts; the local side runs without it. */
async function inCloudEdition<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.RENKU_EDITION;
  process.env.RENKU_EDITION = 'cloud';
  try {
    return await run();
  } finally {
    if (previous === undefined) {
      delete process.env.RENKU_EDITION;
    } else {
      process.env.RENKU_EDITION = previous;
    }
  }
}
