import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { fetchBytes } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createFeatureProject, createSmallProject, writeScenarioSheets, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenku, runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

/** The most an answer may hold and still come back inline. */
const INLINE_LIMIT = 100_000;

function completedResults(report: CommandBatchReport): CommandResult[] {
  if (report.status !== 'completed') {
    throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
  }
  return report.results;
}

/** An answer the agent reads: inline, or downloaded from its file. */
async function answerText(result: CommandResult | undefined): Promise<string> {
  if (result?.stdout !== undefined) {
    return result.stdout;
  }
  if (!result?.answer) {
    throw new Error(`Expected an answer, got ${JSON.stringify(result)}`);
  }
  return (await fetchBytes(result.answer.url)).toString('utf8');
}

function inlineAnswer(result: CommandResult | undefined): string {
  expect(result).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
  expect(result!.answer).toBeUndefined();
  expect(result!.stdout!.length).toBeLessThan(INLINE_LIMIT);
  return result!.stdout!;
}

async function localStdout(project: ScenarioProject, args: string[]): Promise<string> {
  const local = await runLocalRenku(project.homeDir, args, project.projectFolder);
  expect(local.exitCode, local.stderr).toBe(0);
  return local.stdout;
}

const CRITERIA = [
  { key: 'dramaticEnergy', label: 'Dramatic Energy', description: 'How strongly the moment pulls the audience forward.' },
  { key: 'stakes', label: 'Stakes', description: 'How clearly the audience understands what can be lost or gained.' },
  { key: 'characterAgency', label: 'Character Agency', description: "How clearly a character's choice drives the story." },
];

function critique(sceneId: string) {
  return { summary: 'The tide turns.', evidence: [{ sceneId, text: 'The harbor scene.' }], suggestions: ['Make the turn costlier.'] };
}

/** A complete three-act analysis of every Scene, as an agent writes it on its computer. */
function featureAnalysis(sceneIds: string[]) {
  const scores = { dramaticEnergy: 70, stakes: 75, characterAgency: 65 };
  const acts = [sceneIds.slice(0, 50), sceneIds.slice(50, 150), sceneIds.slice(150)];
  const roles = ['hook', 'incitingIncident', 'firstPlotPoint', 'firstPinchPoint', 'midpoint', 'secondPinchPoint', 'secondPlotPoint', 'climax', 'resolution'];
  return {
    structureModel: 'threeAct',
    title: 'Feature study',
    summary: 'Ada and Ben keep going.',
    criteria: CRITERIA,
    actSegments: (['actOne', 'actTwo', 'actThree'] as const).map((role, index) => ({
      role, title: role, synopsis: `${role} of the film.`, sceneIds: acts[index], scoreByCriterion: scores, critique: critique(acts[index]![0]!),
    })),
    keyBeats: roles.map((key, index) => ({
      key, label: key, sceneId: sceneIds[index * 20], synopsis: `The ${key}.`, scoreByCriterion: scores, critique: critique(sceneIds[index * 20]!),
    })),
    sceneGroups: Array.from({ length: 20 }, (_, index) => ({
      title: `Movement ${index + 1}`, synopsis: 'Ten Scenes of one movement.', sceneIds: sceneIds.slice(index * 10, index * 10 + 10),
      scoreByCriterion: scores, critique: critique(sceneIds[index * 10]!),
    })),
    sceneAnalyses: sceneIds.map((sceneId) => ({ sceneId, synopsis: `Scene ${sceneId}.`, scoreByCriterion: scores, critique: critique(sceneId) })),
    suggestedScenes: [],
  };
}

describe('I. Reading and working across a feature film in slices', () => {
  let feature: ScenarioProject;
  let sceneIds: string[];

  beforeAll(async () => {
    feature = await createFeatureProject();
    sceneIds = (await runLocalRenkuJson<{ orderedSceneIds: string[] }>(feature.homeDir, ['screenplay', 'structure'], feature.projectFolder)).orderedSceneIds;
  });

  afterAll(async () => {
    await feature?.close();
  });

  it('I1: screenplay text, a range of Scenes, one character and the outline each come back inline under 100,000 characters', async () => {
    const agent = await connectCloudAgent({ homeDir: feature.homeDir, clientName: 'claude-code' });
    try {
      const commands = [
        ['screenplay', 'show', '--text'],
        ['screenplay', 'show', '--text', '--scenes', '10-20'],
        ['screenplay', 'show', '--text', '--character', 'BEN'],
        ['screenplay', 'show', '--text', '--outline'],
      ];
      const results = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })) }));
      const answers = results.map(inlineAnswer);
      for (const [index, args] of commands.entries()) {
        expect(answers[index]).toBe(await localStdout(feature, args));
      }
      expect(answers[0]).toContain('1. EXT. MARKET - DAY\n\nScene 1. The tide turns at the market.\n\nADA\nLine 1: we keep going.');
      expect(answers[1]!.split('\n\n').filter((part) => /^\d+\. /.test(part)).map((part) => part.split('.')[0])).toEqual(
        Array.from({ length: 11 }, (_, index) => String(index + 10)),
      );
      // Every third Scene is Ben's.
      expect(answers[2]!.match(/^\d+\. /gmu)).toHaveLength(66);
      expect(answers[3]!.trimEnd().split('\n')).toHaveLength(200);
      expect(agent.calls).toHaveLength(1);
    } finally {
      await agent.close();
    }
  });

  it('I2: analysis context by Scene range stays inline, validate answers with issues only, and analysis show reads a range', async () => {
    const agent = await connectCloudAgent({ homeDir: feature.homeDir, clientName: 'codex-mcp-client' });
    try {
      const document = 'tmp/operations/screenplay-analysis.json';
      const files = { [document]: JSON.stringify(featureAnalysis(sceneIds)) };
      const [whole, ranged] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [
        { args: ['screenplay', 'analyze', 'context', '--json'] },
        { args: ['screenplay', 'analyze', 'context', '--scenes', '1-20', '--json'] },
      ] }));
      expect(whole!.answer?.characters).toBeGreaterThan(INLINE_LIMIT);
      const context = JSON.parse(inlineAnswer(ranged)) as { screenplay: { scenes: { id: string }[] } };
      expect(context.screenplay.scenes.map((scene) => scene.id)).toEqual(sceneIds.slice(0, 20));

      const steps: RenkuCommandStep[] = [
        { args: ['screenplay', 'analyze', 'validate', '--file', document, '--json'], files },
        { args: ['screenplay', 'analyze', 'write', '--file', document, '--json'], files },
      ];
      const twin = await createLocalTwin(feature);
      const [validated, written] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: steps }));
      expect(Object.keys(JSON.parse(inlineAnswer(validated)) as object).sort()).toEqual(['project', 'resourceKeys', 'valid', 'warnings']);
      expect(written).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      await twin.run(steps);
      expect(await compareProjects(feature, twin)).toEqual([]);

      const [part] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [
        { args: ['screenplay', 'analyze', 'show', '--active', '--scenes', '50-60', '--json'] },
      ] }));
      const analysis = (JSON.parse(inlineAnswer(part)) as { analysis: ReturnType<typeof featureAnalysis> }).analysis;
      expect(analysis.sceneAnalyses.map((sceneAnalysis) => sceneAnalysis.sceneId)).toEqual(sceneIds.slice(49, 60));
      expect(analysis.actSegments.map((segment) => [segment.role, segment.sceneIds.length])).toEqual([['actOne', 1], ['actTwo', 10]]);

      const invalid = { ...featureAnalysis(sceneIds), sceneAnalyses: [] };
      const [refused] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [
        { args: ['screenplay', 'analyze', 'validate', '--file', 'tmp/operations/invalid-analysis.json', '--json'], files: { 'tmp/operations/invalid-analysis.json': JSON.stringify(invalid) } },
      ] }));
      expect(refused).toMatchObject({ outcome: 'failed', exitCode: 1 });
      const failure = JSON.parse(refused!.stderr!) as { valid: boolean; issues: unknown[] };
      expect(failure).toMatchObject({ valid: false, issues: expect.arrayContaining([expect.objectContaining({ severity: 'error' })]) });
      expect(failure).not.toHaveProperty('analysis');
      expect(agent.calls).toHaveLength(4);
    } finally {
      await agent.close();
    }
  });

  it('I6: Scene Beats context for all 200 Scenes takes two calls: one for the Scene ids, one batch for the context', async () => {
    const agent = await connectCloudAgent({ homeDir: feature.homeDir, clientName: 'claude-code' });
    try {
      const [structure] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [{ args: ['screenplay', 'structure', '--json'] }] }));
      const ids = (JSON.parse(await answerText(structure)) as { orderedSceneIds: string[] }).orderedSceneIds;
      expect(ids).toEqual(sceneIds);
      // A command takes up to 300 arguments, so 100 Scenes go in each.
      const commands = [ids.slice(0, 100), ids.slice(100)].map((half) => ['screenplay', 'beats', 'context', ...half.flatMap((sceneId) => ['--scene', sceneId]), '--json']);
      const results = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })) }));
      const contexts: { scene: { id: string } }[] = [];
      for (const [index, args] of commands.entries()) {
        expect(results[index]).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
        const text = await answerText(results[index]);
        expect(text).toBe(await localStdout(feature, args));
        contexts.push(...(JSON.parse(text) as { scenes: { scene: { id: string } }[] }).scenes);
      }
      expect(contexts.map((context) => context.scene.id)).toEqual(sceneIds);
      expect(agent.calls.length).toBeLessThanOrEqual(3);
    } finally {
      await agent.close();
    }
  });

  it('I6: Beats for 14 Scenes are written in one batch and their storyboard status read in one command', async () => {
    const agent = await connectCloudAgent({ homeDir: feature.homeDir, clientName: 'codex-mcp-client' });
    try {
      const screenplay = await runLocalRenkuJson<{ scenes: { id: string; blocks: { id: string }[] }[] }>(feature.homeDir, ['screenplay', 'show'], feature.projectFolder);
      const scenes = screenplay.scenes.slice(100, 114);
      const twin = await createLocalTwin(feature);
      const steps: RenkuCommandStep[] = scenes.map((scene, index) => {
        const file = `tmp/operations/scene-beats-${index}.json`;
        return {
          args: ['screenplay', 'beats', 'create', '--file', file, '--json'],
          files: { [file]: JSON.stringify({ sceneId: scene.id, beats: [{
            title: 'The tide turns', description: 'The water rises at the quay.', narrativeDevelopment: 'Ada keeps going.',
            narrativePurpose: 'Hold the line.', screenplayBlockIds: [scene.blocks[0]!.id], castMemberIds: [], locationIds: [], propIds: [],
          }] }) },
        };
      });
      const created = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: steps }));
      expect(created.map((result) => result.outcome)).toEqual(steps.map(() => 'succeeded'));
      const revisionIds = await Promise.all(created.map(async (result) => (JSON.parse(await answerText(result)) as { activeRevisionId: string }).activeRevisionId));
      await twin.run(steps);
      expect(await compareProjects(feature, twin)).toEqual([]);

      const [status] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [
        { args: ['screenplay', 'beats', 'storyboard', 'status', ...scenes.flatMap((scene) => ['--scene', scene.id]), '--json'] },
      ] }));
      const statuses = (JSON.parse(inlineAnswer(status)) as { scenes: { sceneId: string; sceneBeatsRevisionId: string; missingBeatIds: string[] }[] }).scenes;
      expect(statuses.map((value) => [value.sceneId, value.sceneBeatsRevisionId])).toEqual(scenes.map((scene, index) => [scene.id, revisionIds[index]]));
      expect(statuses.every((value) => value.missingBeatIds.length === 1)).toBe(true);
      expect(agent.calls).toHaveLength(2);
    } finally {
      await agent.close();
    }
  });
});

describe('I. Large writes', () => {
  let project: ScenarioProject;

  beforeAll(async () => {
    project = await createSmallProject();
  });

  afterAll(async () => {
    await project?.close();
  });

  it('I7: a large screenplay write keeps its effect, and its report returns as a file holding every generated id', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    try {
      const keys = Array.from({ length: 600 }, (_, index) => `added-${index + 1}`);
      const file = 'tmp/operations/screenplay-many-scenes.json';
      const step: RenkuCommandStep = {
        args: ['screenplay', 'apply', '--file', file, '--json'],
        files: { [file]: JSON.stringify({ operations: keys.map((key) => ({
          operation: 'scene.add',
          scene: { key, heading: `EXT. ${key.toUpperCase()} - DAY`, blocks: [{ key: `${key}-action`, type: 'action', text: 'The tide turns.' }] },
          structureEntryKey: `${key}-entry`,
          placement: { at: 'end' },
        })) }) },
      };
      const twin = await createLocalTwin(project);
      const [result] = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: [step] }));
      const [local] = await twin.run([step]);

      expect(result).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      expect(result!.stdout).toBeUndefined();
      expect(result!.answer!.characters).toBeGreaterThan(INLINE_LIMIT);
      const report = JSON.parse(await answerText(result)) as { generatedIdentities: { key: string; id: string }[] };
      const generatedKeys = new Set(report.generatedIdentities.map((identity) => identity.key));
      expect(keys.every((key) => generatedKeys.has(key) && generatedKeys.has(`${key}-action`) && generatedKeys.has(`${key}-entry`))).toBe(true);
      const status = await runLocalRenkuJson<{ counts: { scenes: number } }>(project.homeDir, ['screenplay', 'status'], project.projectFolder);
      expect(status.counts.scenes).toBe(603);
      expect(local!.exitCode).toBe(0);
      expect(await compareProjects(project, twin)).toEqual([]);
    } finally {
      await agent.close();
    }
  });
});

describe('A. Running commands: answers that leave out generation provenance', () => {
  let project: ScenarioProject;
  let castMemberId: string;

  beforeAll(async () => {
    project = await createSmallProject();
    castMemberId = (await runLocalRenkuJson<{ id: string; handle: string }[]>(project.homeDir, ['cast', 'list'], project.projectFolder))
      .find((member) => member.handle === 'ada')!.id;
    // Twenty-five generated profile images, each with a long prompt in its provenance.
    const sheets = await writeScenarioSheets(path.join(project.projectFolder, 'tmp', 'profiles'), 25);
    const prompt = 'A weathered harbor pilot at dawn, salt on her coat, '.repeat(100);
    for (const [index, sheet] of sheets.entries()) {
      const provenance = path.join(project.projectFolder, 'tmp', 'profiles', `provenance-${index}.json`);
      await fs.writeFile(provenance, JSON.stringify({ provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt, request: { prompt } }));
      await runLocalRenkuJson(project.homeDir, ['media', 'import', '--purpose', 'cast.profile', '--target', `cast:${castMemberId}`,
        '--source', path.relative(project.projectFolder, sheet), '--provenance', path.relative(project.projectFolder, provenance)], project.projectFolder);
    }
  });

  afterAll(async () => {
    await project?.close();
  });

  it('A4: asset list and cast context come back inline without provenance, and as files with --include-generation-provenance', async () => {
    const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'codex-mcp-client' });
    try {
      const commands = [
        ['asset', 'list', '--project', project.projectName, '--owner', `cast:${castMemberId}`, '--json'],
        ['cast', 'context', '--cast', castMemberId, '--json'],
      ];
      const lean = completedResults(await agent.call<CommandBatchReport>('renku_command', { commands: commands.map((args) => ({ args })) }));
      for (const [index, args] of commands.entries()) {
        const answer = inlineAnswer(lean[index]);
        expect(answer).not.toContain('generationProvenance');
        expect(answer).toBe(await localStdout(project, args));
      }
      expect((JSON.parse(lean[0]!.stdout!) as { items: unknown[] }).items).toHaveLength(25);

      const full = completedResults(await agent.call<CommandBatchReport>('renku_command', {
        commands: commands.map((args) => ({ args: [...args, '--include-generation-provenance'] })),
      }));
      for (const [index, args] of commands.entries()) {
        expect(full[index]!.answer!.characters).toBeGreaterThan(INLINE_LIMIT);
        const text = await answerText(full[index]);
        expect(text).toBe(await localStdout(project, [...args, '--include-generation-provenance']));
        expect(text.match(/"generationProvenance"/gu)).toHaveLength(25);
      }
    } finally {
      await agent.close();
    }
  });
});
