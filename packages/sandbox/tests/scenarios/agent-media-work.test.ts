import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { fetchBytes, placeFile, uploadLocalFiles, type LocalUpload } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createSmallProject, writeScenarioMedia, writeScenarioSheets, type ScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin, type LocalTwin, type RenkuCommandStep } from './harness/parity.js';

type CompletedBatch = Extract<CommandBatchReport, { status: 'completed' }>;

/**
 * The agent's own image and media work happens on its computer, as locally;
 * these scenarios prove the Renku side: the results go up in one call, into
 * the folder the agent names, and import as they do locally.
 */
describe('E. Image and media work (the agent)', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let media: ScenarioMedia;
  let ids: { harbor: string; ada: string; plan: string; shot: string };

  beforeAll(async () => {
    project = await createSmallProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'codex-mcp-client' });
    media = await writeScenarioMedia(path.join(project.root, 'agent-computer'));
    ids = await createShotListPlan(project);
  });

  afterAll(async () => {
    await agent?.close();
    await project?.close();
  });

  /**
   * One upload call for the agent's files, each into its folder; the same
   * files placed in the local twin; then the same commands on both sides.
   */
  async function bringInAndRun(twin: LocalTwin, uploads: (LocalUpload & { folder: string })[], steps: RenkuCommandStep[]): Promise<CommandResult[]> {
    await uploadLocalFiles(agent, uploads);
    for (const upload of uploads) {
      await placeFile(twin, `${upload.folder}/${path.basename(upload.file)}`, upload.file);
    }
    const report = await agent.call<CompletedBatch>('renku_command', { commands: steps });
    const local = await twin.run(steps);
    expect(report.results.map((result) => result.outcome)).toEqual(steps.map(() => 'succeeded'));
    expect(local.map((result) => result.exitCode)).toEqual(steps.map(() => 0));
    return report.results;
  }

  it('E1: crops of storyboard and location sheets go up in one call and import in one batch', async () => {
    const crops = await writeScenarioSheets(path.join(project.root, 'agent-computer', 'crops'), 3);
    const twin = await createLocalTwin(project);
    const steps = [
      importStep('shot.image', `shot:${ids.shot}`, 'tmp/crops/sheet-1.png', 'Panel 1'),
      importStep('shot.image', `shot:${ids.shot}`, 'tmp/crops/sheet-2.png', 'Panel 2'),
      importStep('location.hero', `location:${ids.harbor}`, 'tmp/crops/sheet-3.png', 'Harbor crop'),
    ];

    await bringInAndRun(twin, crops.map((file) => ({ file, folder: 'tmp/crops' })), steps);

    expect(await compareProjects(project, twin)).toEqual([]);
    expect(agent.calls.slice(-2).map((call) => call.tool)).toEqual(['renku_upload', 'renku_command']);
  });

  it('E2: a contact sheet made on the agent\'s computer goes up and imports', async () => {
    const [sheet] = await writeScenarioSheets(path.join(project.root, 'agent-computer', 'contact'), 1);
    const twin = await createLocalTwin(project);

    await bringInAndRun(twin, [{ file: sheet!, folder: 'tmp/contact-sheets' }], [importStep('location.sheet', `location:${ids.harbor}`, 'tmp/contact-sheets/sheet-1.png', 'Harbor contact sheet')]);

    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('E3: a face-masked copy painted on the agent\'s computer goes up and imports with asset face-mask import', async () => {
    const twin = await createLocalTwin(project);
    const [profile] = await bringInAndRun(twin, [{ file: media.png, folder: 'tmp/profiles' }], [importStep('cast.profile', `cast:${ids.ada}`, 'tmp/profiles/still.png', 'Ada profile')]);
    const cloudAsset = (JSON.parse(profile!.stdout!) as { assetFile: { id: string } }).assetFile.id;
    const localAsset = (await runLocalRenkuJson<{ items: { id: string }[] }>(twin.homeDir, ['asset', 'list', '--project', project.projectName, '--owner', `cast:${ids.ada}`], twin.projectFolder)).items[0]!.id;
    const masked = path.join(project.root, 'agent-computer', 'masks', 'ada-masked.png');
    await fs.mkdir(path.dirname(masked), { recursive: true });
    await sharp(media.png).blur(1).png().toFile(masked);
    const maskStep = (assetFileId: string): RenkuCommandStep => ({ args: ['asset', 'face-mask', 'import', '--project', project.projectName, '--asset-file', assetFileId, '--file', 'tmp/masks/ada-masked.png', '--json'] });

    await uploadLocalFiles(agent, [{ file: masked, folder: 'tmp/masks' }]);
    await placeFile(twin, 'tmp/masks/ada-masked.png', masked);
    const report = await agent.call<CompletedBatch>('renku_command', { commands: [maskStep(cloudAsset)] });
    const [local] = await twin.run([maskStep(localAsset)]);

    const cloudMasked = (JSON.parse(report.results[0]!.stdout!) as { faceMaskedProjectRelativePath: string }).faceMaskedProjectRelativePath;
    expect(local!.exitCode).toBe(0);
    expect(await fs.readFile(path.join(project.projectFolder, cloudMasked))).toEqual(await fs.readFile(masked));
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('E4: first and last frames taken from a downloaded video go up and import', async () => {
    await uploadLocalFiles(agent, [{ file: media.mp4, folder: 'tmp/takes' }]);
    await agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] });
    const { files } = await agent.call<{ files: { url: string }[] }>('renku_download', { paths: ['tmp/takes/clip.mp4'] });
    expect(await fetchBytes(files[0]!.url)).toEqual(await fs.readFile(media.mp4));
    const frames = await writeScenarioSheets(path.join(project.root, 'agent-computer', 'frames'), 2);
    const twin = await createLocalTwin(project);

    await bringInAndRun(twin, frames.map((file) => ({ file, folder: 'tmp/frames' })), [
      importStep('shot-plan.video-first-frame', `shot-plan:${ids.plan}`, 'tmp/frames/sheet-1.png', 'First frame'),
      importStep('shot-plan.video-last-frame', `shot-plan:${ids.plan}`, 'tmp/frames/sheet-2.png', 'Last frame'),
    ]);

    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('E5: audio and video excerpts and a time-scaled copy go up with its time map and import', async () => {
    const folder = path.join(project.root, 'agent-computer', 'excerpts');
    await fs.mkdir(folder, { recursive: true });
    const excerpts = { video: path.join(folder, 'excerpt.mp4'), audio: path.join(folder, 'excerpt.mp3'), retimed: path.join(folder, 'excerpt-retimed.mp4'), timeMap: path.join(folder, 'excerpt-retimed.time-map.json') };
    await fs.copyFile(media.mp4, excerpts.video);
    await fs.copyFile(media.mp3, excerpts.audio);
    await fs.copyFile(media.mp4, excerpts.retimed);
    await fs.writeFile(excerpts.timeMap, JSON.stringify({ source: 'excerpt.mp4', scale: 1.25, points: [[0, 0], [12, 15]] }));
    const twin = await createLocalTwin(project);
    const reference = (file: string, mediaKind: string, title: string): RenkuCommandStep => ({
      args: ['shot-plan', 'reference', 'import', '--shot-plan', ids.plan, '--source', `tmp/excerpts/${file}`, '--media-kind', mediaKind, '--title', title, '--json'],
    });

    await bringInAndRun(twin, Object.values(excerpts).map((file) => ({ file, folder: 'tmp/excerpts' })), [
      reference('excerpt.mp4', 'video', 'Excerpt'),
      reference('excerpt.mp3', 'audio', 'Excerpt audio'),
      reference('excerpt-retimed.mp4', 'video', 'Excerpt at 1.25x'),
    ]);

    expect(await fs.readFile(path.join(project.projectFolder, 'tmp', 'excerpts', 'excerpt-retimed.time-map.json'))).toEqual(await fs.readFile(excerpts.timeMap));
    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('E6: images resized for a provider go up and get 24-hour provider-input links with their real type', async () => {
    const resized = path.join(project.root, 'agent-computer', 'provider', 'harbor-1024.png');
    await fs.mkdir(path.dirname(resized), { recursive: true });
    await sharp({ create: { width: 1024, height: 576, channels: 3, background: { r: 10, g: 60, b: 90 } } }).png().toFile(resized);

    await uploadLocalFiles(agent, [{ file: resized, folder: 'tmp/provider-inputs' }]);
    await agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] });
    const { files } = await agent.call<{ files: { url: string; expiresAt: string; contentType: string; size: number }[] }>('renku_download', { paths: ['tmp/provider-inputs/harbor-1024.png'], providerInput: true });
    const fetched = await fetch(files[0]!.url);

    expect(files[0]).toMatchObject({ contentType: 'image/png', size: (await fs.stat(resized)).size });
    expect(Date.parse(files[0]!.expiresAt) - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect(fetched.headers.get('content-type')).toBe('image/png');
    expect(fetched.headers.get('content-disposition')).toMatch(/^inline/);
    expect(Buffer.from(await fetched.arrayBuffer())).toEqual(await fs.readFile(resized));
  });

  it('E7: a video rendered from frames goes up and imports as the plan\'s take', async () => {
    const render = path.join(project.root, 'agent-computer', 'renders', 'harbor-render.mp4');
    await fs.mkdir(path.dirname(render), { recursive: true });
    await fs.copyFile(media.mp4, render);
    const twin = await createLocalTwin(project);

    await bringInAndRun(twin, [{ file: render, folder: 'tmp/renders' }], [importStep('shot-plan.video-generation', `shot-plan:${ids.plan}`, 'tmp/renders/harbor-render.mp4', 'Rendered take')]);

    expect(await compareProjects(project, twin)).toEqual([]);
  });

  it('E8: a document the agent\'s own program computed goes up as a file and a command reads it', async () => {
    const computed = path.join(project.root, 'agent-computer', 'computed', 'cast-operations.json');
    await fs.mkdir(path.dirname(computed), { recursive: true });
    await fs.writeFile(computed, JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'gus', handle: 'gus', name: 'Gus Vale' } }] }));
    const twin = await createLocalTwin(project);

    await bringInAndRun(twin, [{ file: computed, folder: 'tmp/computed' }], [{ args: ['cast', 'apply', '--file', 'tmp/computed/cast-operations.json', '--json'] }]);

    expect(await compareProjects(project, twin)).toEqual([]);
  });
});

function importStep(purpose: string, target: string, source: string, title: string): RenkuCommandStep {
  return { args: ['media', 'import', '--purpose', purpose, '--target', target, '--source', source, '--title', title, '--json'] };
}

/** The ids the scenarios import against, with a Shot List plan of one Shot on the first Scene. */
async function createShotListPlan(project: ScenarioProject): Promise<{ harbor: string; ada: string; plan: string; shot: string }> {
  const renku = <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);
  const [harbor] = await renku<{ id: string }[]>(['location', 'list']);
  const ada = (await renku<{ id: string; handle: string }[]>(['cast', 'list'])).find((member) => member.handle === 'ada')!;
  const scene = (await renku<{ scenes: { id: string }[] }>(['screenplay', 'show'])).scenes[0]!;
  const document = path.join(project.root, 'fixture-input', 'shot-list-plan.json');
  await fs.writeFile(document, JSON.stringify({ kind: 'shotPlanCreate', type: 'shot-list', sceneId: scene.id, title: 'Harbor coverage', coverage: null, shots: [{ title: 'Wide', description: 'The harbor at dawn.', brief: {} }] }));
  const { shotPlan } = await renku<{ shotPlan: { id: string; shots: { id: string }[] } }>(['shot-plan', 'create', '--file', document]);
  return { harbor: harbor!.id, ada: ada.id, plan: shotPlan.id, shot: shotPlan.shots[0]!.id };
}
