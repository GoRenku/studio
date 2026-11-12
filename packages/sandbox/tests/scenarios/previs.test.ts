import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport } from '../../src/agent-tools/command-batch.js';
import { packFolderContents, placeFile, readFolderFiles, uploadLocalFiles } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, writeScenarioMedia, writeScenarioSheets, type ScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

type CompletedBatch = Extract<CommandBatchReport, { status: 'completed' }>;

interface PrevisReport {
  revisions: { id: string; sourceDirectory: string; render: { projectRelativePath: string } | null }[];
}

/**
 * Blender and ffmpeg run on the agent's computer, as locally. Their results
 * reach Renku Cloud in one upload call: the source folder as an archive
 * unpacked on arrival, and the render and excerpts as files.
 */
describe('H. Previs', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let media: ScenarioMedia;
  let planId: string;
  let revisionId: string;

  beforeAll(async () => {
    project = await createSmallProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    media = await writeScenarioMedia(path.join(project.root, 'agent-computer'));
    planId = await createPrevisPlan(project);
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  it('H3: a Blender source archive and its render go up in one call and register as a Previs revision', async () => {
    const blender = path.join(project.root, 'agent-computer', 'blender');
    const sources = path.join(blender, 'approach-sources');
    await writeTree(sources, {
      'build_previs.py': 'import bpy\n# camera on a rail toward the harbor\n',
      'description.md': '# Approach\n\nA slow push toward the harbor wall.\n',
      'assets/textures/wall.png': 'wall texture',
      'assets/rigs/camera.json': '{"rail": [0, 0, 10]}',
    });
    packFolderContents(sources, path.join(blender, 'approach-sources.tar'));
    const render = path.join(blender, 'approach-render.mp4');
    await fs.copyFile(media.mp4, render);
    const twin = await createLocalTwin(project);
    const register: RenkuCommandStep = {
      args: ['shot-plan', 'previs', 'register', '--shot-plan', planId, '--file', 'tmp/operations/previs-register.json', '--json'],
      files: { 'tmp/operations/previs-register.json': JSON.stringify({ sourceDirectory: 'tmp/previs/approach-sources', renderPath: 'tmp/previs/approach-render.mp4', title: 'Blender approach' }) },
    };

    const uploads = await uploadLocalFiles(agent, [
      { file: path.join(blender, 'approach-sources.tar'), folder: 'tmp/previs', unpack: true },
      { file: render, folder: 'tmp/previs' },
    ]);
    const report = await agent.call<CompletedBatch>('renku_command', { commands: [register] });
    for (const [name, bytes] of await readFolderFiles(sources)) {
      await fs.mkdir(path.dirname(path.join(twin.projectFolder, 'tmp', 'previs', 'approach-sources', name)), { recursive: true });
      await fs.writeFile(path.join(twin.projectFolder, 'tmp', 'previs', 'approach-sources', name), bytes);
    }
    await placeFile(twin, 'tmp/previs/approach-render.mp4', render);
    const [local] = await twin.run([register]);

    expect(uploads.map((upload) => upload.path)).toEqual(['tmp/previs/approach-sources', 'tmp/previs/approach-render.mp4']);
    expect(report.results[0]).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    expect(local!.exitCode).toBe(0);
    const revision = (JSON.parse(report.results[0]!.stdout!) as PrevisReport).revisions[0]!;
    const localRevision = (JSON.parse(local!.stdout) as PrevisReport).revisions[0]!;
    revisionId = revision.id;
    expect(await readFolderFiles(path.join(project.projectFolder, revision.sourceDirectory))).toEqual(await readFolderFiles(sources));
    expect(await fs.readFile(path.join(project.projectFolder, revision.render!.projectRelativePath))).toEqual(await fs.readFile(render));
    // Renku names each render at random, on both sides.
    const renderNames = { cloud: [path.basename(revision.render!.projectRelativePath)], local: [path.basename(localRevision.render!.projectRelativePath)] };
    expect(await compareProjects(project, twin, renderNames)).toEqual([]);
    expect(agent.calls.slice(-2).map((call) => call.tool)).toEqual(['renku_upload', 'renku_command']);
  });

  it('H4: frames and excerpts made from the Previs go up in one call and register in one batch of reference imports', async () => {
    const work = path.join(project.root, 'agent-computer', 'previs-to-video');
    const frames = await writeScenarioSheets(work, 2);
    const excerpt = path.join(work, 'approach-excerpt.mp4');
    const retimed = path.join(work, 'approach-excerpt-0.8x.mp4');
    await fs.copyFile(media.mp4, excerpt);
    await fs.copyFile(media.mp4, retimed);
    const twin = await createLocalTwin(project);
    const reference = (file: string, mediaKind: string, title: string): RenkuCommandStep => ({
      args: ['shot-plan', 'reference', 'import', '--shot-plan', planId, '--previs-revision', revisionId, '--source', `tmp/previs-to-video/${path.basename(file)}`, '--media-kind', mediaKind, '--title', title, '--json'],
    });
    const steps = [
      reference(frames[0]!, 'image', 'First frame'),
      reference(frames[1]!, 'image', 'Last frame'),
      reference(excerpt, 'video', 'Approach excerpt'),
      reference(retimed, 'video', 'Approach excerpt at 0.8x'),
    ];
    const files = [...frames, excerpt, retimed];

    await uploadLocalFiles(agent, files.map((file) => ({ file, folder: 'tmp/previs-to-video' })));
    for (const file of files) {
      await placeFile(twin, `tmp/previs-to-video/${path.basename(file)}`, file);
    }
    const report = await agent.call<CompletedBatch>('renku_command', { commands: steps });
    const local = await twin.run(steps);

    expect(report.results.map((result) => result.outcome)).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded']);
    expect(local.map((result) => result.exitCode)).toEqual([0, 0, 0, 0]);
    expect(await compareProjects(project, twin)).toEqual([]);
    expect(agent.calls.slice(-2).map((call) => call.tool)).toEqual(['renku_upload', 'renku_command']);
  });
});

async function writeTree(root: string, files: Record<string, string>): Promise<void> {
  for (const [relativePath, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, relativePath)), { recursive: true });
    await fs.writeFile(path.join(root, relativePath), text);
  }
}

/** A Previs plan on the first Scene, made with renku as an earlier session would have. */
async function createPrevisPlan(project: ScenarioProject): Promise<string> {
  const renku = <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);
  const scene = (await renku<{ scenes: { id: string }[] }>(['screenplay', 'show'])).scenes[0]!;
  const document = path.join(project.root, 'fixture-input', 'previs-plan.json');
  await fs.writeFile(document, JSON.stringify({ kind: 'shotPlanCreate', type: 'previs', sceneId: scene.id, title: 'Approach', coverage: null, shots: [] }));
  return (await renku<{ shotPlan: { id: string } }>(['shot-plan', 'create', '--file', document])).shotPlan.id;
}
