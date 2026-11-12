import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { placeFile, uploadLocalFiles } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, writeScenarioMedia, writeScenarioSheets, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

type CompletedBatch = Extract<CommandBatchReport, { status: 'completed' }>;

/** The commands most looped over one item at a time take a list document instead. */
describe('H and M. List forms', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  const renku = <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);

  beforeAll(async () => {
    project = await createSmallProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  it('H4: frames and excerpts made from the Previs go up in one call and register from one reference list', async () => {
    const { planId, revisionId } = await registerPrevisRevision(project);
    const work = path.join(project.root, 'agent-computer', 'previs-to-video');
    const media = await writeScenarioMedia(path.join(work, 'media'));
    const frames = await writeScenarioSheets(work, 2);
    const excerpt = path.join(work, 'approach-excerpt.mp4');
    const retimed = path.join(work, 'approach-excerpt-0.8x.mp4');
    await fs.copyFile(media.mp4, excerpt);
    await fs.copyFile(media.mp4, retimed);
    const files = [...frames, excerpt, retimed];
    const list = 'tmp/operations/shot-plan-references.json';
    const step: RenkuCommandStep = {
      args: ['shot-plan', 'reference', 'import', '--shot-plan', planId, '--file', list, '--json'],
      files: { [list]: JSON.stringify({ references: [
        { source: 'tmp/previs-to-video/sheet-1.png', mediaKind: 'image', title: 'First frame', previsRevision: revisionId },
        { source: 'tmp/previs-to-video/sheet-2.png', mediaKind: 'image', title: 'Last frame', previsRevision: revisionId },
        { source: 'tmp/previs-to-video/approach-excerpt.mp4', mediaKind: 'video', title: 'Approach excerpt', summary: 'Frames 0 to 48 of the revision.', previsRevision: revisionId },
        { source: 'tmp/previs-to-video/approach-excerpt-0.8x.mp4', mediaKind: 'video', title: 'Approach excerpt at 0.8x', previsRevision: revisionId },
      ] }) },
    };
    const twin = await createLocalTwin(project);
    const calls = agent.calls.length;

    await uploadLocalFiles(agent, files.map((file) => ({ file, folder: 'tmp/previs-to-video' })));
    const report = await agent.call<CompletedBatch>('renku_command', { commands: [step] });
    for (const file of files) {
      await placeFile(twin, `tmp/previs-to-video/${path.basename(file)}`, file);
    }
    const [local] = await twin.run([step]);

    expect(report.results[0]).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(local!.exitCode).toBe(0);
    const imported = JSON.parse(report.results[0]!.stdout!) as { assetFiles: { title: string; authoredFrom: { previsRevisionId?: string } }[] };
    expect(imported.assetFiles.map((assetFile) => assetFile.title)).toEqual(['First frame', 'Last frame', 'Approach excerpt', 'Approach excerpt at 0.8x']);
    expect(imported.assetFiles.every((assetFile) => assetFile.authoredFrom.previsRevisionId === revisionId)).toBe(true);
    expect(await compareProjects(project, twin)).toEqual([]);
    expect(agent.calls.slice(calls).map((call) => call.tool)).toEqual(['renku_upload', 'renku_command']);
  });

  it('H4: a reference list with one bad entry registers nothing and names every issue', async () => {
    const { planId, revisionId } = await registerPrevisRevision(project, 'Second approach');
    const list = 'tmp/operations/shot-plan-references-bad.json';
    const step: RenkuCommandStep = {
      args: ['shot-plan', 'reference', 'import', '--shot-plan', planId, '--file', list, '--json'],
      files: { [list]: JSON.stringify({ references: [
        { source: 'tmp/previs-to-video/sheet-1.png', mediaKind: 'image', title: 'First frame', previsRevision: revisionId },
        { source: 'tmp/previs-to-video/missing.png', mediaKind: 'image', title: 'Missing frame', previsRevision: revisionId },
        { source: 'tmp/previs-to-video/approach-excerpt.mp4', mediaKind: 'audio', title: 'Wrong kind', previsRevision: revisionId },
      ] }) },
    };
    const twin = await createLocalTwin(project);
    const report = await agent.call<CompletedBatch>('renku_command', { commands: [step] });
    await twin.run([step]);

    expect(report.results[0]).toMatchObject({ outcome: 'failed', exitCode: 1 });
    const failure = JSON.parse(report.results[0]!.stderr!) as { error: { code: string }; issues: { location: { path: string[] } }[] };
    expect(failure.error.code).toBe('CORE_SHOT_PLAN_REFERENCE_LIST_INVALID');
    expect(failure.issues.map((issue) => issue.location.path.slice(0, 2).join('.'))).toEqual(['references.1', 'references.2']);
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('M2: one asset select list chooses the profile image of several Cast Members in one command', async () => {
    const cast = await renku<{ id: string; handle: string }[]>(['cast', 'list']);
    const sheets = await writeScenarioSheets(path.join(project.projectFolder, 'tmp', 'profiles'), 4);
    const profiles: Record<string, string[]> = {};
    for (const [index, member] of cast.entries()) {
      for (const sheet of sheets.slice(index * 2, index * 2 + 2)) {
        const imported = await renku<{ assetFile: { id: string } }>(['media', 'import', '--purpose', 'cast.profile', '--target', `cast:${member.id}`,
          '--source', path.relative(project.projectFolder, sheet)]);
        (profiles[member.id] ??= []).push(imported.assetFile.id);
      }
    }
    const list = 'tmp/operations/asset-selections.json';
    const step: RenkuCommandStep = {
      args: ['asset', 'select', '--project', project.projectName, '--file', list, '--json'],
      files: { [list]: JSON.stringify({ selections: cast.map((member) => ({ target: `cast:${member.id}`, assetFile: profiles[member.id]![1] })) }) },
    };
    const twin = await createLocalTwin(project);

    const report = await agent.call<CompletedBatch>('renku_command', { commands: [step] });
    const [local] = await twin.run([step]);

    expect(report.results[0]).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(local!.exitCode).toBe(0);
    const selected = JSON.parse(report.results[0]!.stdout!) as { selections: { selectedAssetFileId: string }[] };
    expect(selected.selections.map((selection) => selection.selectedAssetFileId)).toEqual(cast.map((member) => profiles[member.id]![1]));
    for (const member of cast) {
      const page = await renku<{ selectedAssetFileId: string }>(['asset', 'list', '--project', project.projectName, '--owner', `cast:${member.id}`]);
      expect(page.selectedAssetFileId).toBe(profiles[member.id]![1]);
    }
    expect(await compareProjects(project, twin)).toEqual([]);
  });
});

/** A Previs plan on the first Scene with one registered revision, made with renku as an earlier session would have. */
async function registerPrevisRevision(project: ScenarioProject, title = 'Approach'): Promise<{ planId: string; revisionId: string }> {
  const renku = <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);
  const scene = (await renku<{ scenes: { id: string }[] }>(['screenplay', 'show'])).scenes[0]!;
  const input = path.join(project.root, 'fixture-input');
  await fs.mkdir(input, { recursive: true });
  await fs.writeFile(path.join(input, 'previs-plan.json'), JSON.stringify({ kind: 'shotPlanCreate', type: 'previs', sceneId: scene.id, title, coverage: null, shots: [] }));
  const planId = (await renku<{ shotPlan: { id: string } }>(['shot-plan', 'create', '--file', path.join(input, 'previs-plan.json')])).shotPlan.id;
  const sources = path.join(project.projectFolder, 'tmp', 'previs', `${planId}-sources`);
  await fs.mkdir(sources, { recursive: true });
  await fs.writeFile(path.join(sources, 'build_previs.py'), 'import bpy\n# camera on a rail toward the harbor\n');
  const media = await writeScenarioMedia(path.join(project.root, 'fixture-input', `${planId}-media`));
  await fs.copyFile(media.mp4, path.join(project.projectFolder, 'tmp', 'previs', `${planId}-render.mp4`));
  const report = await renku<{ revisions: { id: string }[] }>(['shot-plan', 'previs', 'register', '--shot-plan', planId,
    '--source-directory', `tmp/previs/${planId}-sources`, '--render', `tmp/previs/${planId}-render.mp4`, '--title', title]);
  return { planId, revisionId: report.revisions[0]!.id };
}
