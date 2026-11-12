import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenku, runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type LocalTwin, type RenkuCommandStep } from './harness/parity.js';

const TARGET = 'harbor-film';

interface SeededTarget {
  castMemberId: string;
  locationId: string;
  propId: string;
}

describe('A. Running commands: the project a command acts on', () => {
  let project: ScenarioProject;
  let target: ScenarioProject;
  let seeded: SeededTarget;
  let agent: CloudAgent;

  beforeAll(async () => {
    project = await createSmallProject();
    target = { ...project, projectName: TARGET, projectFolder: path.join(project.storageRoot, TARGET) };
    seeded = await seedTargetProject(project);
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  it('A8: a batch writes cast, location, prop and production-design documents to --project while another project is current', async () => {
    const currentTwin = await createLocalTwin(project);
    const targetTwin = await createTwinWithCurrentProject(target, project);
    const steps = targetedSteps(seeded);

    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps });
    const local = await targetTwin.run(steps);

    expect(report).toMatchObject({ status: 'completed', results: steps.map((_, index) => ({ index, outcome: 'succeeded', exitCode: 0 })) });
    expect(local.map((result) => result.exitCode)).toEqual(steps.map(() => 0));
    expect(await compareProjects(target, targetTwin)).toEqual([]);
    expect(await compareProjects(project, currentTwin)).toEqual([]);
    await expect(runLocalRenkuJson(project.homeDir, ['project', 'current'], project.root))
      .resolves.toMatchObject({ project: { projectName: project.projectName } });
  });

  it('A9: info with no Studio tab open uses the current project', async () => {
    const twin = await createLocalTwin(project);
    const steps: RenkuCommandStep[] = [
      { args: ['info', 'show', '--json'] },
      { args: ['info', 'set', '--logline', 'A ferry brings a stranger to the harbor.', '--json'] },
    ];

    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps });
    const local = await twin.run(steps);

    expect(report).toMatchObject({ status: 'completed', results: [
      { index: 0, outcome: 'succeeded', exitCode: 0, stderr: '' },
      { index: 1, outcome: 'succeeded', exitCode: 0 },
    ] });
    if (report.status !== 'completed') {
      throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
    }
    expect(JSON.parse(report.results[0]!.stdout!)).toMatchObject({ project: { projectName: project.projectName } });
    expect(report.results[0]!.stdout).toBe(local[0]!.stdout);
    expect(local.map((result) => result.exitCode)).toEqual([0, 0]);
    expect(await compareProjects(project, twin)).toEqual([]);
  });
});

/** Makes the second project the batch writes to, with one Cast Member, Location and Prop to design, then reopens the first. */
async function seedTargetProject(project: ScenarioProject): Promise<SeededTarget> {
  const input = path.join(project.root, 'a8-input');
  await fs.mkdir(input, { recursive: true });
  const write = async (name: string, document: unknown) => {
    const file = path.join(input, name);
    await fs.writeFile(file, JSON.stringify(document));
    return file;
  };
  await runLocalRenkuJson(project.homeDir, ['create', TARGET, '--title', 'Harbor Film'], project.root);
  const cast = await runLocalRenkuJson<Applied>(project.homeDir, ['cast', 'apply', '--file', await write('cast.json', {
    kind: 'castOperations',
    operations: [{ operation: 'castMember.add', castMember: { key: 'envoy', handle: 'envoy', name: 'Envoy' } }],
  })], project.root);
  const location = await runLocalRenkuJson<Applied>(project.homeDir, ['location', 'apply', '--file', await write('location.json', {
    kind: 'locationOperations',
    operations: [{ operation: 'location.add', location: { key: 'quay', handle: 'quay', name: 'Quay' } }],
  })], project.root);
  const prop = await runLocalRenkuJson<Applied>(project.homeDir, ['prop', 'apply', '--file', await write('prop.json', {
    kind: 'propOperations',
    operations: [{ operation: 'prop.add', prop: { key: 'lantern', handle: 'lantern', name: 'Lantern' } }],
  })], project.root);
  await runLocalRenkuJson(project.homeDir, ['project', 'open', project.projectName], project.root);
  return {
    castMemberId: cast.generatedIds[0]!.id,
    locationId: location.generatedIds[0]!.id,
    propId: prop.generatedIds[0]!.id,
  };
}

interface Applied {
  generatedIds: { id: string }[];
}

/** A local twin of `target` whose Renku home also holds `current`, opened as the current project. */
async function createTwinWithCurrentProject(target: ScenarioProject, current: ScenarioProject): Promise<LocalTwin> {
  const twin = await createLocalTwin(target);
  await fs.cp(current.projectFolder, path.join(twin.storageRoot, current.projectName), { recursive: true });
  const opened = await runLocalRenku(twin.homeDir, ['project', 'open', current.projectName, '--json'], twin.storageRoot);
  expect(opened.exitCode).toBe(0);
  return twin;
}

function targetedSteps(seeded: SeededTarget): RenkuCommandStep[] {
  const step = (args: string[], file: string, document: unknown): RenkuCommandStep => ({
    args: [...args, '--project', TARGET, '--file', file, '--json'],
    files: { [file]: JSON.stringify(document) },
  });
  return [
    step(['cast', 'apply'], 'tmp/operations/a8-cast.json', {
      kind: 'castOperations',
      operations: [{ operation: 'castMember.add', castMember: { key: 'pilot', handle: 'pilot', name: 'Harbor Pilot' } }],
    }),
    step(['location', 'apply'], 'tmp/operations/a8-location.json', {
      kind: 'locationOperations',
      operations: [{ operation: 'location.add', location: { key: 'lighthouse', handle: 'lighthouse', name: 'Lighthouse' } }],
    }),
    step(['prop', 'apply'], 'tmp/operations/a8-prop.json', {
      kind: 'propOperations',
      operations: [{ operation: 'prop.add', prop: { key: 'rope', handle: 'rope', name: 'Mooring Rope' } }],
    }),
    step(['cast', 'design', 'write'], 'tmp/operations/a8-cast-design.json', castDesign(seeded.castMemberId)),
    step(['production-design', 'location', 'write'], 'tmp/operations/a8-location-design.json', locationDesign(seeded.locationId)),
    step(['production-design', 'prop', 'write'], 'tmp/operations/a8-prop-design.json', propDesign(seeded.propId)),
  ];
}

function castDesign(castMemberId: string) {
  return {
    kind: 'castDesign',
    castMemberId,
    title: 'Envoy Casting Direction',
    design: {
      interpretation: { roleUnderstanding: 'A careful messenger.', audienceRead: ['wary'], contradictions: ['Polite but pressing'] },
      appearance: { ageRead: 'forties', posture: 'upright', movement: 'measured' },
      performance: {
        behavioralPressure: ['Weighs each word'],
        stillness: ['Waits for answers'],
        gesture: ['Open palms'],
        statusShifts: ['Guest becomes witness'],
        sceneEnergy: ['Tense'],
      },
      costume: { baseWardrobeLogic: ['Travel-worn formal layers'] },
      voiceCasting: { voiceIdentity: 'Low, deliberate voice' },
      continuity: { mustRemainConsistent: ['Measured movement'], canChange: ['Fatigue'] },
      generationGuidance: {
        characterSheetPositive: ['envoy portrait'],
        characterSheetNegative: ['modern clothing'],
        profilePositive: ['three-quarter portrait'],
        profileNegative: ['glamour lighting'],
      },
    },
  };
}

function locationDesign(locationId: string) {
  return {
    kind: 'locationDesign',
    locationId,
    title: 'Quay Production Design',
    design: {
      spatialThesis: 'A working quay under siege pressure.',
      architecture: ['Stone quay'],
      setDressing: ['Coiled ropes'],
      materialsAndSurfaces: ['Wet stone'],
      atmosphere: ['Sea mist'],
      recurringObjects: [{ name: 'chain boom', description: 'Iron chain across the harbor mouth.' }],
      continuity: ['Chain stays visible'],
      locationSheetGuidance: ['Show the quay and harbor mouth'],
      generationGuidance: ['Old stone harbor'],
    },
  };
}

function propDesign(propId: string) {
  return {
    kind: 'propDesign',
    propId,
    title: 'Lantern Prop Design',
    design: {
      designThesis: 'A small light carried through dark scenes.',
      formAndSilhouette: ['Pierced brass cylinder'],
      materialsAndSurfaces: ['Brass'],
      constructionAndFunction: ['Hinged door'],
      scaleAndHandling: ['Carried in one hand'],
      statesAndVariants: ['Lit', 'unlit'],
      continuity: ['Handle on the left'],
      propSheetGuidance: ['Show front and open door'],
      generationGuidance: ['Brass lantern'],
    },
  };
}
