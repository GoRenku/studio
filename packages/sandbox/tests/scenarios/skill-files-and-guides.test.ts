import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readDefaultModelList } from '@gorenku/studio-core/server';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { linkBundledDefaultModelList } from '../../src/processes/bundled-default-model-list.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

const DETAIL = { lowest: { image_size: 'square' }, mid: { image_size: 'landscape' }, highest: { image_size: 'portrait' } };
const STILL_ROUTE = { provider: 'acme', model: { key: 'acme-still', name: 'Acme Still' }, count: 3 };

/**
 * The skills bundled into the sandbox image live under RENKU_SKILLS_ROOT.
 * Commands and the sandbox's start read them by `skill:<skill>/<path>`, and
 * the person's own model notes and casting defaults live in Renku.
 */
describe('B, F, J and K. Skill files, personal guides and rounds from the casting defaults', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let skillsRoot: string;
  let previousSkillsRoot: string | undefined;
  const renku = <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);

  beforeAll(async () => {
    project = await createSmallProject();
    skillsRoot = await writeBundledSkills(path.join(project.root, 'bundled-skills'));
    previousSkillsRoot = process.env.RENKU_SKILLS_ROOT;
    process.env.RENKU_SKILLS_ROOT = skillsRoot;
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  });

  afterAll(async () => {
    await agent?.close();
    if (previousSkillsRoot === undefined) {
      delete process.env.RENKU_SKILLS_ROOT;
    } else {
      process.env.RENKU_SKILLS_ROOT = previousSkillsRoot;
    }
    await project?.close();
  });

  it('J4: the sandbox start links the bundled Default Model List, and Settings and commands read it', async () => {
    const bundled = path.join(skillsRoot, 'skills', 'media-producer', 'references', 'default-models.json');
    expect(await readDefaultModelList({ homeDir: project.homeDir })).toEqual({ state: 'notLinked' });

    await linkBundledDefaultModelList();

    expect(await readDefaultModelList({ homeDir: project.homeDir })).toMatchObject({
      state: 'linked', file: bundled, generationTypes: { image: [{ model: 'acme-still', name: 'Acme Still' }] },
    });
    const [estimate] = await runInCloud(agent, [{ args: ['generation', 'estimate', '--provider', 'acme', '--model', 'image-basic', '--detail', 'mid', '--json'] }]);
    expect(estimate).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(JSON.parse(estimate!.stdout!)).toMatchObject({ state: 'computed', amountUsd: expect.any(Number) });
  });

  it('K4: --route-index and the Default Model List take skill:<skill>/<path> in the sandbox, and a path outside the skill is refused', async () => {
    const results = await runInCloud(agent, [
      { args: ['generation', 'models', 'list', '--route-index', 'skill:acme-media-provider/references/supported-routes.json', '--json'] },
      { args: ['generation', 'default-models', 'link', '--file', 'skill:media-producer/references/default-models.json', '--json'] },
      { args: ['generation', 'models', 'list', '--route-index', 'skill:acme-media-provider/../media-producer/references/default-models.json', '--json'] },
    ], 'continue');

    expect(results.map((result) => result.exitCode)).toEqual([0, 0, 1]);
    expect(JSON.parse(results[0]!.stdout!)).toMatchObject({
      routes: [{ provider: 'acme', apiId: 'image-basic', name: 'Acme image basic', source: 'bundled' }],
    });
    expect(JSON.parse(results[1]!.stdout!)).toMatchObject({ file: path.join(skillsRoot, 'skills', 'media-producer', 'references', 'default-models.json') });
    expect(JSON.parse(results[2]!.stderr!)).toMatchObject({ error: { code: 'CORE_SKILL_REFERENCE_OUTSIDE_SKILL' } });
  });

  it('B5: a personal model guide written in the cloud reads back exactly, as it does locally', async () => {
    const guide = 'tmp/scratch/acme-image-basic-guide.md';
    const markdown = '# Acme image basic\n\nLead with the subject, then the light. Keep it under forty words.\n';
    const identity = ['--provider', 'acme', '--model', 'image-basic'];
    const steps: RenkuCommandStep[] = [
      { args: ['generation', 'models', 'guide', 'write', ...identity, '--file', guide, '--json'], files: { [guide]: markdown } },
      { args: ['generation', 'models', 'guide', 'show', ...identity, '--json'] },
    ];
    const twin = await createLocalTwin(project);

    const [cloudWrite, cloudShow] = await runInCloud(agent, steps);
    const [localWrite, localShow] = await twin.run(steps);

    expect([cloudWrite!.exitCode, cloudShow!.exitCode, localWrite!.exitCode, localShow!.exitCode]).toEqual([0, 0, 0, 0]);
    expect(JSON.parse(cloudShow!.stdout!)).toMatchObject({ provider: 'acme', apiId: 'image-basic', markdown });
    expect(JSON.parse(localShow!.stdout)).toMatchObject({ provider: 'acme', apiId: 'image-basic', markdown });
  });

  it('F17: a casting round from the casting defaults equals the round the same defaults give through --file', async () => {
    await linkBundledDefaultModelList();
    const ada = (await renku<{ id: string; handle: string }[]>(['cast', 'list'])).find((member) => member.handle === 'ada')!;
    const scene = (await renku<{ scenes: { id: string }[] }>(['screenplay', 'show'])).scenes[0]!;
    const input = path.join(project.root, 'fixture-input');
    await fs.mkdir(input, { recursive: true });
    await fs.writeFile(path.join(input, 'looks.json'), JSON.stringify({ kind: 'castLooksPlan', castMemberId: ada.id, looks: [{ name: 'Harbor years', sceneIds: [scene.id] }] }));
    await fs.writeFile(path.join(input, 'casting.json'), JSON.stringify({ candidateRoutes: [STILL_ROUTE], characterSheetRoutes: [], candidateDetail: 'mid', characterSheetDetail: 'highest' }));
    const look = (await renku<{ looks: { id: string }[] }>(['cast', 'looks', 'write', '--file', path.join(input, 'looks.json')])).looks[0]!;
    await renku(['settings', 'casting', 'set', '--file', path.join(input, 'casting.json')]);
    const twin = await createLocalTwin(project);

    const [fromDefaults] = await runInCloud(agent, [{ args: ['cast', 'casting', 'round', 'create', '--project', project.projectName, '--look', look.id, '--json'] }]);
    const roundFile = 'tmp/operations/casting-round.json';
    const [fromFile] = await twin.run([{
      args: ['cast', 'casting', 'round', 'create', '--project', project.projectName, '--file', roundFile, '--json'],
      files: { [roundFile]: JSON.stringify({
        kind: 'castingRoundCreate',
        subject: { kind: 'castLook', id: look.id },
        routes: [STILL_ROUTE],
        maxConcurrentGenerations: 5,
        referenceAssetFileIds: [],
        estimatedCost: { amount: 0.06, currency: 'USD' },
      }) },
    }]);

    expect(fromDefaults).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(fromFile!.exitCode).toBe(0);
    expect(JSON.parse(fromDefaults!.stdout!)).toMatchObject({
      detail: 'mid',
      round: { subject: { kind: 'castLook', id: look.id }, routes: [STILL_ROUTE], maxConcurrentGenerations: 5, referenceAssetFileIds: [], estimatedCost: { amount: 0.06, currency: 'USD' } },
    });
    await fs.rm(path.join(twin.projectFolder, roundFile));
    expect(await compareProjects(project, twin)).toEqual([]);
  });
});

/** Runs one batch through renku_command and returns its results. */
async function runInCloud(agent: CloudAgent, commands: RenkuCommandStep[], onFailure: 'stop' | 'continue' = 'stop'): Promise<CommandResult[]> {
  const report = await agent.call<CommandBatchReport>('renku_command', { commands, onFailure });
  if (report.status !== 'completed') {
    throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
  }
  return report.results;
}

/** A skills folder laid out as the image bundles studio-skills: `skills/<skill>/...`, with fictional routes only. */
async function writeBundledSkills(root: string): Promise<string> {
  const files: Record<string, unknown> = {
    'skills/media-producer/references/default-models.json': {
      formatVersion: 2,
      generationTypes: {
        image: [{ model: 'acme-still', name: 'Acme Still', providers: [{ provider: 'acme', route: 'image-basic', detail: DETAIL }], recommendedFor: ['acme'] }],
        imageEdit: [],
        video: [],
        audio: [],
      },
    },
    'skills/acme-media-provider/references/supported-routes.json': { provider: 'acme', routes: [{ apiId: 'image-basic', name: 'Acme image basic' }] },
  };
  for (const [relativePath, value] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, relativePath)), { recursive: true });
    await fs.writeFile(path.join(root, relativePath), JSON.stringify(value));
  }
  return root;
}
