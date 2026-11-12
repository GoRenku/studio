import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { startFakeProviderMcp } from './harness/fake-provider-mcp.js';
import { createFeatureProject, createSmallProject, writeScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { compareProjects, createLocalTwin } from './harness/parity.js';

describe('the cloud scenario harness', () => {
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

  it('runs the renku program with the acme provider composed in', async () => {
    const twin = await createLocalTwin(project);
    await fs.writeFile(path.join(twin.homeDir, 'acme-route.json'), JSON.stringify({ provider: 'acme', apiId: 'image-basic', name: 'Acme Image Basic' }));
    const imported = await runLocalRenkuJson<{ provider: string }>(twin.homeDir, ['generation', 'models', 'import', '--file', 'acme-route.json', '--if-revision', 'absent'], twin.homeDir);
    expect(imported.provider).toBe('acme');
  });

  it('reports every row a local run added that the cloud run did not', async () => {
    const twin = await createLocalTwin(project);
    const [local] = await twin.run([{
      args: ['cast', 'apply', '--file', 'tmp/operations/cast-operations.json', '--json'],
      files: { 'tmp/operations/cast-operations.json': JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'eli', handle: 'eli', name: 'Eli Stone' } }] }) },
    }]);
    expect(local!.exitCode).toBe(0);
    const differences = await compareProjects(project, twin);
    expect(differences.some((line) => line.startsWith('table cast_member: only in local') && line.includes('Eli Stone'))).toBe(true);
    expect(differences).toContain('file tmp/operations/cast-operations.json: only in local');
  });

  it('serves media and download links with byte ranges and takes uploads through upload links', async () => {
    const media = await writeScenarioMedia(path.join(project.projectFolder, 'tmp', 'media'));
    const clip = await fs.readFile(media.mp4);
    const { files } = await agent.call<{ files: { url: string }[] }>('renku_download', { paths: ['tmp/media/clip.mp4'] });
    const mediaLink = await agent.links.client.createMediaLink(project.projectName, 'tmp/media/clip.mp4');
    for (const url of [files[0]!.url, mediaLink.url]) {
      const whole = await fetch(url);
      expect(Buffer.from(await whole.arrayBuffer())).toEqual(clip);
      const part = await fetch(url, { headers: { Range: 'bytes=4-11' } });
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes 4-11/${clip.length}`);
      expect(Buffer.from(await part.arrayBuffer())).toEqual(clip.subarray(4, 12));
    }

    const still = await fs.readFile(media.png);
    const { uploads: [upload] } = await agent.call<{ uploads: { uploadUrl: string; path: string }[] }>('renku_upload', { uploads: [{ fileName: 'still.png', size: still.length }] });
    expect((await fetch(upload!.uploadUrl, { method: 'PUT', body: still })).status).toBe(201);
    await agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] });
    expect(await fs.readFile(path.join(project.projectFolder, upload!.path))).toEqual(still);
  });

  it('writes small media files of every kind', async () => {
    const media = await writeScenarioMedia(path.join(project.root, 'media'));
    const head = async (file: string, end: number) => (await fs.readFile(file)).subarray(0, end);
    expect((await head(media.png, 4)).subarray(1).toString('ascii')).toBe('PNG');
    expect((await head(media.mp4, 8)).subarray(4).toString('ascii')).toBe('ftyp');
    expect([...(await head(media.mp3, 2))]).toEqual([0xff, 0xfb]);
    expect((await head(media.pdf, 5)).toString('ascii')).toBe('%PDF-');
    expect((await head(media.fdx, 5)).toString('ascii')).toBe('<?xml');
    for (const file of Object.values(media)) {
      expect((await fs.stat(file)).size).toBeLessThan(200 * 1024);
    }
  });

  it('runs a fake provider that records requests and the most jobs running at once', async () => {
    const provider = await startFakeProviderMcp({ jobDurationMs: 50 });
    try {
      const jobs = await Promise.all(['harbor', 'market', 'tower'].map((prompt) =>
        provider.call<{ jobId: string }>('submit', { model: 'image-basic', input: { prompt } })));
      expect(provider.peakRunningJobs()).toBe(3);
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(await provider.call('status', { jobId: jobs[0]!.jobId })).toEqual({ jobId: jobs[0]!.jobId, status: 'completed' });
      const { files } = await provider.call<{ files: { url: string; contentType: string }[] }>('result', { jobId: jobs[0]!.jobId });
      const image = await fetch(files[0]!.url);
      expect(image.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await image.arrayBuffer()).subarray(1, 4).toString('ascii')).toBe('PNG');
      await expect(provider.call('submit', { model: 'voice-basic', input: { text: 'Hello.' } })).rejects.toThrow(/ENGINE_REQUEST_INVALID/);
      expect(provider.requests.map((request) => request.tool)).toEqual(['submit', 'submit', 'submit', 'status', 'result', 'submit']);
    } finally {
      await provider.close();
    }
  });

  it('builds a feature project with 200 Scenes from a generated FDX', async () => {
    const feature = await createFeatureProject();
    try {
      const screenplay = await runLocalRenkuJson<{ scenes: unknown[] }>(feature.homeDir, ['screenplay', 'show'], feature.projectFolder);
      expect(screenplay.scenes).toHaveLength(200);
    } finally {
      await feature.close();
    }
  });
});
