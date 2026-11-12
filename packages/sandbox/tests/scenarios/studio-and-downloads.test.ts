import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createProviderAvailabilityReader } from '@gorenku/studio-cli/runtime-composition';
import { createProjectDataService, type StudioProjectRef } from '@gorenku/studio-core/server';
import { startMovieStudioServer, type MovieStudioServerInstance } from '@gorenku/studio/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BusyState } from '../../src/activity/busy-state.js';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { projectArchivesRoute } from '../../src/processes/control-routes/project-archives.js';
import { fetchBytes, readFolderFiles } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { createFeatureProject, featureScreenplayFdx, writeScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { startLoopbackServer } from './harness/loopback-server.js';
import { compareProjects, createLocalTwin, type RenkuCommandStep } from './harness/parity.js';

/** The front door's address, as the sandbox gives it to every process it starts. */
const PUBLIC_ORIGIN = 'https://renku-cloud.test';
const REQUEST_PATH = 'tmp/operations/media-generation/harbor-still.json';

interface ProjectArchiveAnswer {
  archiveUrl: string;
  expiresAt: string;
  files: { path: string; size: number }[];
}

describe('C, F, G, H, I and J. Studio, recording and project downloads in Renku Cloud', () => {
  let project: ScenarioProject;
  let agent: CloudAgent;
  let studio: MovieStudioServerInstance;
  let restoreCloudEnvironment: () => void;
  let projectRef: StudioProjectRef;
  let studioToken: string;

  beforeAll(async () => {
    project = await createFeatureProject();
    agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
    restoreCloudEnvironment = useEnvironment({ RENKU_EDITION: 'cloud', RENKU_PUBLIC_ORIGIN: PUBLIC_ORIGIN });
    const studioAssets = path.join(project.root, 'studio-assets');
    await fs.mkdir(studioAssets, { recursive: true });
    // Started as the sandbox starts it: the cloud edition, with provider availability composed as the CLI composes it.
    studio = await startMovieStudioServer({ distPath: studioAssets, edition: 'cloud', providerAvailability: createProviderAvailabilityReader(), host: '127.0.0.1', port: 0 });
    projectRef = await createProjectDataService().resolveStudioProjectRef({ projectName: project.projectName });
    const bootstrap = await fetch(`${studio.url}/studio-api/bootstrap`, { headers: { 'X-Renku-Studio-Bootstrap': '1' } });
    const { studioApiToken, edition } = (await bootstrap.json()) as { studioApiToken: string; edition: string };
    expect(edition).toBe('cloud');
    studioToken = studioApiToken;
  });

  afterAll(async () => {
    await studio?.stop();
    restoreCloudEnvironment?.();
    await agent?.close();
    await project?.close();
  });

  const showPreview: RenkuCommandStep = {
    args: ['generation', 'preview', 'show', '--file', REQUEST_PATH, '--json'],
    files: {
      [REQUEST_PATH]: JSON.stringify({
        provider: 'acme', model: 'image-basic', mediaKind: 'image',
        prompt: 'A stone harbor at dawn.', request: { prompt: 'A stone harbor at dawn.' },
      }),
    },
  };

  async function runCommands(steps: RenkuCommandStep[]): Promise<CommandResult[]> {
    const report = await agent.call<CommandBatchReport>('renku_command', { commands: steps });
    if (report.status !== 'completed') {
      throw new Error(`renku_command is still running: ${JSON.stringify(report)}`);
    }
    for (const result of report.results) {
      expect(result, result.stderr).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
    }
    return report.results;
  }

  async function studioApi(pathname: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.method && init.method !== 'GET') {
      headers.set('X-Renku-Studio-Token', studioToken);
      headers.set('Content-Type', 'application/json');
    }
    return await fetch(`${studio.url}${pathname}`, { ...init, headers });
  }

  it('F5: a preview shown with no Studio tab open waits, and studio current gives the address to open', async () => {
    const [preview, current] = await runCommands([showPreview, { args: ['studio', 'current', '--json'] }]);

    expect(JSON.parse(preview!.stdout!)).toMatchObject({ valid: true, requestCount: 1, studio: { delivery: 'waiting' } });
    expect(JSON.parse(current!.stdout!).studio).toEqual({ running: true, url: PUBLIC_ORIGIN });
  });

  it('G4: the waiting preview shows once a tab opens the project, and the next preview reaches that tab', async () => {
    const opened = await studioApi('/studio-api/studio/events/browser-sessions/active', {
      method: 'POST',
      body: JSON.stringify({
        browserSessionId: 'studio_browser_scenario', activityKind: 'focused', projectRef,
        focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
      }),
    });
    expect(opened.status).toBe(200);

    const waiting = (await (await studioApi(`/studio-api/studio/events/generation-previews/waiting?projectId=${projectRef.id}`)).json()) as { requestEventIds: string[]; previews: { documentPath: string }[] };
    expect(waiting.requestEventIds).toHaveLength(1);
    expect(waiting.previews.map((entry) => entry.documentPath)).toEqual([REQUEST_PATH]);
    const shown = await studioApi('/studio-api/studio/events/generation-previews/shown', {
      method: 'POST',
      body: JSON.stringify({ browserSessionId: 'studio_browser_scenario', projectRef, requestEventIds: waiting.requestEventIds }),
    });
    expect(shown.status).toBe(200);
    expect(await (await studioApi(`/studio-api/studio/events/generation-previews/waiting?projectId=${projectRef.id}`)).json()).toEqual({ requestEventIds: [], previews: [] });

    const [preview] = await runCommands([showPreview]);
    expect(JSON.parse(preview!.stdout!).studio).toEqual({ delivery: 'delivered' });
  });

  it('I5: screenplay fdx update puts the uploaded FDX in place for the person\'s review, as the local program does', async () => {
    const twin = await createLocalTwin(project);
    const edited = featureScreenplayFdx(201);
    const step: RenkuCommandStep = {
      args: ['screenplay', 'fdx', 'update', '--source', 'tmp/uploads/feature-film.fdx', '--json'],
      files: { 'tmp/uploads/feature-film.fdx': edited },
    };

    const [cloud] = await runCommands([step]);
    const [local] = await twin.run([step]);

    expect(JSON.parse(cloud!.stdout!)).toMatchObject({
      exportPath: 'screenplay/edit/script.fdx', state: 'pending',
      nextStep: expect.stringContaining('reviews and applies the update in Studio'),
    });
    expect(local!.exitCode).toBe(0);
    expect(await fs.readFile(path.join(project.projectFolder, 'screenplay', 'edit', 'script.fdx'), 'utf8')).toBe(edited);
    expect(await compareProjects(project, twin)).toEqual([]);
    const status = (await (await studioApi(`/studio-api/projects/${project.projectName}/screenplay/fdx-update`)).json()) as { status: { state: string } };
    expect(status.status.state).toBe('pending');
  });

  it('J2: Studio in the cloud edition downloads the FDX export and supporting files', async () => {
    const fdx = await studioApi(`/studio-api/projects/${project.projectName}/screenplay/fdx-update/download`);
    expect(fdx.headers.get('content-disposition')).toBe('attachment; filename="script.fdx"');
    expect(Buffer.from(await fdx.arrayBuffer()).toString('utf8')).toBe(featureScreenplayFdx(201));

    const supporting = (await (await studioApi(`/studio-api/projects/${project.projectName}/supporting-files`)).json()) as { items: { assetFile: { id: string; projectRelativePath: string } }[] };
    expect(supporting.items.length).toBeGreaterThan(0);
    const file = supporting.items[0]!.assetFile;
    const download = await studioApi(`/studio-api/projects/${project.projectName}/supporting-files/${file.id}/download`);
    expect(download.headers.get('content-disposition')).toMatch(/^attachment; /);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(await fs.readFile(path.join(project.projectFolder, file.projectRelativePath)));
  });

  it('C7: the project downloads route hands over the whole project and one folder as archives whose listings match', async () => {
    const media = await writeScenarioMedia(path.join(project.root, 'agent-computer'));
    await fs.mkdir(path.join(project.projectFolder, 'cast', 'ada'), { recursive: true });
    await fs.copyFile(media.png, path.join(project.projectFolder, 'cast', 'ada', 'portrait.png'));
    await fs.copyFile(media.mp4, path.join(project.projectFolder, 'cast', 'ada', 'screen-test.mp4'));
    const busy = new BusyState();
    const route = projectArchivesRoute({ storage: agent.storage.client, links: agent.links.client, busy });
    const control = await startLoopbackServer(async (request, response) => route(request, response));
    const askFor = async (body: unknown) => await fetch(`${control.origin}/project-archives`, { method: 'POST', body: JSON.stringify(body) });
    try {
      const whole = (await (await askFor({ projectName: project.projectName })).json()) as ProjectArchiveAnswer;
      const unpackedProject = await unpackArchive(whole.archiveUrl, path.join(project.root, 'person-computer', 'movies', project.projectName));
      const projectFiles = await readFolderFiles(unpackedProject);
      expect(whole.files).toEqual([...projectFiles].map(([filePath, bytes]) => ({ path: filePath, size: bytes.length })));
      expect([...projectFiles.keys()]).toEqual(expect.arrayContaining(['.renku/project.sqlite', 'cast/ada/portrait.png', 'cast/ada/screen-test.mp4']));
      expect([...projectFiles.keys()].filter((filePath) => filePath.startsWith('tmp/') || filePath.endsWith('-wal') || filePath.endsWith('-shm'))).toEqual([]);
      for (const [filePath, bytes] of projectFiles) {
        if (filePath !== '.renku/project.sqlite') {
          expect(bytes, filePath).toEqual(await fs.readFile(path.join(project.projectFolder, filePath)));
        }
      }
      expect(await scenesOf(path.dirname(unpackedProject))).toEqual(await scenesOf(project.storageRoot));

      const folder = (await (await askFor({ projectName: project.projectName, folder: 'cast/ada' })).json()) as ProjectArchiveAnswer;
      const unpackedFolder = await unpackArchive(folder.archiveUrl, path.join(project.root, 'person-computer', 'ada'));
      expect(folder.files).toEqual([
        { path: 'cast/ada/portrait.png', size: (await fs.stat(media.png)).size },
        { path: 'cast/ada/screen-test.mp4', size: (await fs.stat(media.mp4)).size },
      ]);
      expect([...(await readFolderFiles(unpackedFolder)).keys()]).toEqual(['portrait.png', 'screen-test.mp4']);

      expect((await askFor({ projectName: 'no-such-film' })).status).toBe(404);
      expect((await askFor({ projectName: project.projectName, folder: 'cast/nobody' })).status).toBe(404);
      expect((await askFor({ folder: 'cast' })).status).toBe(400);
      expect(busy.isBusy()).toBe(false);
    } finally {
      await control.close();
    }
  });

  it('J3: Studio in the cloud edition shows each provider as reached through the AI app or not available in Renku Cloud', async () => {
    const response = await studioApi('/studio-api/provider-availability', { headers: { 'X-Renku-Studio-Token': studioToken } });
    const { resource } = (await response.json()) as { resource: { providers: { available: boolean; reason: string }[] } };

    expect(resource.providers).toEqual(await createProviderAvailabilityReader().read());
    expect(resource.providers.length).toBeGreaterThan(0);
    for (const provider of resource.providers) {
      expect(provider.reason).toBe(provider.available ? 'through-ai-app' : 'not-in-cloud');
    }
    expect(resource.providers.some((provider) => provider.available)).toBe(true);
  });

  it('H1: staging record hands back the recorder link while it waits, and finishes when the page saves the recording', async () => {
    const planId = await createStagedPrevisPlan();
    const recorder = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code', commandWaitMs: 500 });
    try {
      let report = await recorder.call<CommandBatchReport>('renku_command', { commands: [{ args: ['shot-plan', 'staging', 'record', '--shot-plan', planId, '--json'] }] });
      while (report.status === 'running' && !report.runningCommand) {
        report = await recorder.call<CommandBatchReport>('renku_command', { runId: report.runId });
      }
      if (report.status !== 'running') {
        throw new Error(`staging record finished before a recording was saved: ${JSON.stringify(report)}`);
      }
      const { recorderUrl } = JSON.parse(report.runningCommand!.stdout) as { recorderUrl: string };
      expect(recorderUrl).toBe(`${PUBLIC_ORIGIN}/record/staging/${project.projectName}/${planId}`);

      // The person opens the link; the recorder page reads the staging and saves its recording through Studio, as it does locally.
      const staging = (await (await studioApi(`/studio-api/projects/${project.projectName}/screenplay/shot-plans/${planId}/staging`)).json()) as { resolvedHash: string };
      const form = new FormData();
      form.set('manifest', JSON.stringify({ coverage: [] }));
      form.set('cut', new Blob([minimalMp4({ width: 640, height: 360, frames: 48 })], { type: 'video/mp4' }), 'cut.mp4');
      const saved = await fetch(`${studio.url}/studio-api/projects/${project.projectName}/screenplay/shot-plans/${planId}/staging/recordings`, {
        method: 'POST',
        headers: { 'X-Renku-Studio-Token': studioToken, 'X-Renku-Staging-Hash': staging.resolvedHash },
        body: form,
      });
      expect(saved.status).toBe(200);
      const pageReport = await saved.json();

      while (report.status === 'running') {
        report = await recorder.call<CommandBatchReport>('renku_command', { runId: report.runId });
      }
      const [result] = report.results;
      expect(result).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
      const [linkLine, ...answer] = result!.stdout!.split('\n');
      expect(JSON.parse(linkLine!)).toEqual({ recorderUrl });
      expect(JSON.parse(answer.join('\n'))).toEqual(pageReport);
      expect(pageReport).toMatchObject({ shotPlanId: planId, revision: { number: 1 } });
    } finally {
      await recorder.close();
    }
  });

  /** A Previs plan on the first Scene with a one-camera staging, written the way the agent writes one. */
  async function createStagedPrevisPlan(): Promise<string> {
    const input = path.join(project.root, 'fixture-input');
    await fs.mkdir(input, { recursive: true });
    const scene = (await runLocalRenkuJson<{ scenes: { id: string }[] }>(project.homeDir, ['screenplay', 'show'], project.projectFolder)).scenes[0]!;
    await fs.writeFile(path.join(input, 'staged-plan.json'), JSON.stringify({ kind: 'shotPlanCreate', type: 'previs', sceneId: scene.id, title: 'Harbor hold', coverage: null, shots: [] }));
    const planId = (await runLocalRenkuJson<{ shotPlan: { id: string } }>(project.homeDir, ['shot-plan', 'create', '--file', path.join(input, 'staged-plan.json')], project.projectFolder)).shotPlan.id;
    await fs.writeFile(path.join(input, 'staging.json'), JSON.stringify({
      frameRate: { numerator: 24, denominator: 1 }, frameCount: 48, output: { width: 640, height: 360 }, locationId: null,
      cast: [], extras: [], props: [], dressing: [],
      cameras: [{ key: 'wide', label: 'Wide', lens: 32, placement: { kind: 'fixed', position: [0, 2, 6], aim: [0, 1, 0] }, marks: [] }],
      cuts: [{ id: 'open', frame: 0, camera: 'wide' }],
      dialogue: [],
      description: 'A wide hold on the harbor.\n',
    }));
    await runLocalRenkuJson(project.homeDir, ['shot-plan', 'staging', 'write', '--shot-plan', planId, '--expected-version', 'new', '--file', path.join(input, 'staging.json')], project.projectFolder);
    return planId;
  }

  /** Downloads an archive and unpacks it into `folder`, as `tar -xf <archive> -C <folder>` does on the person's computer. */
  async function unpackArchive(url: string, folder: string): Promise<string> {
    await fs.mkdir(folder, { recursive: true });
    const archive = `${folder}.tar`;
    await fs.writeFile(archive, await fetchBytes(url));
    execFileSync('tar', ['-xf', archive, '-C', folder]);
    return folder;
  }

  /** The project's Scene headings as renku reads them from the project in `storageRoot`. */
  async function scenesOf(storageRoot: string): Promise<unknown> {
    const homeDir = path.join(storageRoot, '..', `${path.basename(storageRoot)}-home`);
    await fs.mkdir(homeDir, { recursive: true });
    await runLocalRenkuJson(homeDir, ['init', storageRoot], storageRoot);
    const structure = await runLocalRenkuJson<{ orderedSceneIds: string[] }>(homeDir, ['screenplay', 'structure', '--project', project.projectName], storageRoot);
    return structure.orderedSceneIds;
  }
});

/** A minimal MP4 with one video track: only the boxes Renku's recording check reads, as the recorder page's encoder writes them. */
function minimalMp4(input: { width: number; height: number; frames: number }): Uint8Array {
  const u32 = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const box = (type: string, ...payloads: Buffer[]) => {
    const payload = Buffer.concat(payloads);
    return Buffer.concat([u32(payload.length + 8), Buffer.from(type, 'ascii'), payload]);
  };
  const tkhd = box('tkhd', Buffer.alloc(76), u32(input.width * 65536), u32(input.height * 65536));
  const mdhd = box('mdhd', Buffer.alloc(12), u32(24), u32(input.frames), Buffer.alloc(4));
  const hdlr = box('hdlr', Buffer.alloc(8), Buffer.from('vide', 'ascii'), Buffer.alloc(13));
  const stbl = box('stbl', box('stts', Buffer.alloc(4), u32(1), u32(input.frames), u32(1)), box('stsz', Buffer.alloc(8), u32(input.frames)));
  const moov = box('moov', box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', stbl))));
  return new Uint8Array(Buffer.concat([box('ftyp', Buffer.from('isom', 'ascii'), u32(512)), moov]));
}

function useEnvironment(values: Record<string, string>): () => void {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}
