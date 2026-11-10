import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { createProjectDataService, initRenkuConfig } from '@gorenku/studio-core/server';
import { openCurrentProject } from '@gorenku/studio-core/server/project-selection';
import type { ShotPlanPrevisReport, ShotPlanStaging } from '@gorenku/studio-core/client';
import { createFakeCostEstimator } from '../testing/fake-cost-estimator.js';
import { createCodexServer } from '../server.js';
import { choosablePrevisVideos } from './chooser/open.js';
import type { PrevisVideoChooser, PrevisVideoConsumeResult } from './contracts.js';
import { testPanelRuntime } from '../testing/panel-runtime.js';

const service = createProjectDataService();

let root: string;
let homeDir: string;
let html: string;
let client: Client;
let server: ReturnType<typeof createCodexServer>;
let shotPlanId: string;
let report: ShotPlanPrevisReport;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-previs-video-'));
  homeDir = path.join(root, 'home');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await service.createMovieProject({ homeDir, projectName: 'movie', title: 'Previs video fixture' });
  await openCurrentProject({ homeDir, projectName: 'movie' });
  await service.applyScreenplayOperations({
    homeDir, projectName: 'movie',
    operations: [{ operation: 'scene.add', scene: { key: 'harbor', heading: 'EXT. HARBOR - DAY', blocks: [] }, structureEntryKey: 'harbor-entry', placement: { at: 'end' } }],
  } as never);
  const [scene] = (await service.readScreenplayStructure({ homeDir, projectName: 'movie' })).screenplay.scenes;
  shotPlanId = (await service.createShotPlan({ homeDir, projectName: 'movie', type: 'previs', sceneId: scene!.id, title: 'Harbor staging', coverage: null, shots: [] })).shotPlan.id;
  await record(null, staging([]), []);
  await record(1, staging([{ id: 'close-early', camera: 'close', startFrame: 12, endFrame: 24 }]), [{ camera: 'close', startFrame: 12, endFrame: 48 }]);
  report = await service.readShotPlanPrevis({ homeDir, projectName: 'movie', shotPlanId });

  html = path.join(root, 'app.html');
  await fs.writeFile(html, '<!doctype html><html><body>Panel</body></html>');
  server = createCodexServer({ version: 'test', generationReviewHtml: html, dialogueDirectionHtml: html, imageEditHtml: html, imageEditTargetChooserHtml: html, previsVideoChooserHtml: html, routeChooserHtml: html, castingRoundHtml: html, castingBoardHtml: html, castingWardrobeHtml: html, costEstimator: createFakeCostEstimator(), homeDir, ...testPanelRuntime(homeDir) });
  client = await connectedClient(server, 'codex-mcp-client', { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [RESOURCE_MIME_TYPE] } } });
});

afterAll(async () => {
  await client?.close();
  await server?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function record(expectedVersion: number | null, document: ShotPlanStaging, coverageVideos: Array<{ camera: string; startFrame: number; endFrame: number }>) {
  const written = await service.writeShotPlanStaging({ homeDir, projectName: 'movie', shotPlanId, expectedVersion, staging: document });
  await service.recordShotPlanStaging({
    homeDir, projectName: 'movie', shotPlanId, resolvedHash: written.resolvedHash!, cutVideo: fakeMp4(48),
    coverageVideos: coverageVideos.map((span) => ({ ...span, video: fakeMp4(span.endFrame - span.startFrame) })),
  });
}

function staging(coverage: NonNullable<ShotPlanStaging['coverage']>): ShotPlanStaging {
  return {
    frameRate: { numerator: 24, denominator: 1 },
    frameCount: 48,
    output: { width: 640, height: 360 },
    locationId: null,
    cast: [], extras: [], props: [], dressing: [],
    cameras: [
      { key: 'wide', label: 'Wide', lens: 32, placement: { kind: 'fixed', position: [0, 2, 6], aim: [0, 1, 0] }, marks: [] },
      { key: 'close', label: 'Close', lens: 85, placement: { kind: 'fixed', position: [0, 1.6, 2], aim: [0, 1.5, 0] }, marks: [] },
    ],
    cuts: [{ id: 'open', frame: 0, camera: 'wide' }, { id: 'push', frame: 24, camera: 'close' }],
    coverage,
    dialogue: [],
    description: '',
  };
}

async function connectedClient(target: ReturnType<typeof createCodexServer>, name: string, capabilities: Record<string, unknown>) {
  const connected = new Client({ name, version: '1.0.0' }, { capabilities });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await target.connect(serverTransport);
  await connected.connect(clientTransport);
  return connected;
}

async function call<T>(name: string, input: Record<string, unknown>): Promise<T> {
  const result = await client.callTool({ name, arguments: input });
  if (result.isError) throw Object.assign(new Error(JSON.stringify(result.structuredContent)), { structuredContent: result.structuredContent });
  return result.structuredContent as T;
}

async function callError(name: string, input: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: input });
  expect(result.isError).toBe(true);
  return result.structuredContent as { error: { code: string; message: string; suggestion?: string } };
}

async function choose(input: Record<string, unknown> = {}): Promise<PrevisVideoChooser> {
  return (await call<{ chooser: PrevisVideoChooser }>('previs.video.choose', { project: 'movie', shotPlanId, ...input })).chooser;
}

describe('Previs video chooser', () => {
  it('shows every revision\'s videos newest first and hands one answer to the agent once', async () => {
    const [first, second] = report.revisions;
    const coverageVideoId = second!.coverageVideos[0]!.id;
    const result = await client.callTool({ name: 'previs.video.choose', arguments: { project: 'movie', shotPlanId } });
    const opened = (result.structuredContent as { chooser: PrevisVideoChooser }).chooser;
    expect((result.content as Array<{ text: string }>)[0]!.text).toBe(`Previs video chooser ${opened.chooserId} is open. End the turn now and wait. The user's choice arrives as a message; consume it once with previs.video.consume.`);
    expect(opened).toMatchObject({ revision: 1, answer: null });
    expect(opened.candidates.map((candidate) => [candidate.name, candidate.previsRevisionId, candidate.coverageVideoId])).toEqual([
      ['Revision 2 · Edit', second!.id, null],
      ['Revision 2 · Close 0.5–2.0 s', second!.id, coverageVideoId],
      ['Revision 1 · Edit', first!.id, null],
    ]);
    const media = await client.readResource({ uri: opened.candidates[1]!.videoUri });
    expect(media.contents[0]).toMatchObject({ uri: opened.candidates[1]!.videoUri, mimeType: 'video/mp4' });
    expect(Buffer.from((media.contents[0] as { blob: string }).blob, 'base64')).toEqual(Buffer.from(fakeMp4(36)));

    expect((await callError('previs.video.consume', { chooserId: opened.chooserId })).error.code).toBe('CODEX_PREVIS_VIDEO_INVALID');
    expect((await callError('previs.video.respond', { chooserId: opened.chooserId, choice: { status: 'chosen', previsRevisionId: first!.id, coverageVideoId } })).error.code).toBe('CODEX_PREVIS_VIDEO_INVALID');
    const answered = (await call<{ chooser: PrevisVideoChooser }>('previs.video.respond', { chooserId: opened.chooserId, choice: { status: 'chosen', previsRevisionId: second!.id, coverageVideoId } })).chooser;
    expect(answered).toMatchObject({ revision: 2, answer: { status: 'chosen', previsRevisionId: second!.id, coverageVideoId } });
    const state = await client.readResource({ uri: `renku-previs-video://${opened.chooserId}` });
    expect(JSON.parse((state.contents[0] as { text: string }).text)).toEqual(answered);
    expect((await callError('previs.video.respond', { chooserId: opened.chooserId, choice: { status: 'canceled' } })).error.code).toBe('CODEX_PREVIS_VIDEO_INVALID');

    expect(await call<PrevisVideoConsumeResult>('previs.video.consume', { chooserId: opened.chooserId })).toEqual({
      status: 'chosen', chooserId: opened.chooserId, project: 'movie', shotPlanId,
      previsRevisionId: second!.id, coverageVideoId, name: 'Revision 2 · Close 0.5–2.0 s',
    });
    expect(await call<PrevisVideoConsumeResult>('previs.video.consume', { chooserId: opened.chooserId })).toEqual({ status: 'alreadyConsumed', chooserId: opened.chooserId });
  });

  it('shows one revision\'s videos and records a cancel', async () => {
    const [, second] = report.revisions;
    const opened = await choose({ previsRevisionId: second!.id });
    expect(opened.candidates.map((candidate) => candidate.name)).toEqual(['Revision 2 · Edit', 'Revision 2 · Close 0.5–2.0 s']);
    await call('previs.video.respond', { chooserId: opened.chooserId, choice: { status: 'canceled' } });
    expect(await call<PrevisVideoConsumeResult>('previs.video.consume', { chooserId: opened.chooserId })).toEqual({ status: 'canceled', chooserId: opened.chooserId });
  });

  it('refuses a single video, an unknown revision and an unknown chooser', async () => {
    const [first] = report.revisions;
    expect((await callError('previs.video.choose', { project: 'movie', shotPlanId, previsRevisionId: first!.id })).error).toMatchObject({
      code: 'CODEX_PREVIS_VIDEO_INVALID', message: 'There is only one previs video: Revision 1 · Edit.', suggestion: 'Name the only video instead of opening the chooser.',
    });
    expect((await callError('previs.video.choose', { project: 'movie', shotPlanId, previsRevisionId: 'previs_revision_missing' })).error.code).toBe('CODEX_PREVIS_VIDEO_NOT_FOUND');
    expect((await callError('previs.video.consume', { chooserId: 'chooser_missing' })).error.code).toBe('CODEX_PREVIS_VIDEO_NOT_FOUND');
    await expect(client.readResource({ uri: 'renku-previs-video://chooser_missing/media/missing' })).rejects.toMatchObject({ data: { error: { code: 'CODEX_PREVIS_VIDEO_NOT_FOUND' } } });
  });

  it('asks for a revision when there are more than 24 videos', () => {
    const second = report.revisions[1]!;
    const revisions = (count: number) => ({ ...report, revisions: Array.from({ length: count }, (_, index) => ({ ...second, id: `previs_revision_${index}`, number: index + 1 })) });
    expect(choosablePrevisVideos(revisions(12))).toHaveLength(24);
    expect(() => choosablePrevisVideos(revisions(13))).toThrow(expect.objectContaining({
      code: 'CODEX_PREVIS_VIDEO_INVALID', suggestion: 'Pass previsRevisionId to choose among one revision\'s videos.',
    }));
    expect(choosablePrevisVideos(revisions(13), 'previs_revision_12')).toHaveLength(2);
  });

  it('refuses hosts that cannot show the chooser', async () => {
    const isolated = createCodexServer({ version: 'test', generationReviewHtml: html, dialogueDirectionHtml: html, imageEditHtml: html, imageEditTargetChooserHtml: html, previsVideoChooserHtml: html, routeChooserHtml: html, castingRoundHtml: html, castingBoardHtml: html, castingWardrobeHtml: html, costEstimator: createFakeCostEstimator(), homeDir, ...testPanelRuntime(homeDir) });
    const isolatedClient = await connectedClient(isolated, 'claude-code', {});
    try {
      const result = await isolatedClient.callTool({ name: 'previs.video.choose', arguments: { project: 'movie', shotPlanId } });
      expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: 'CODEX_PREVIS_VIDEO_UNSUPPORTED' } } });
    } finally {
      await isolatedClient.close();
      await isolated.close();
    }
  });

  it('registers the inline chooser resource', async () => {
    const resource = await client.readResource({ uri: 'ui://renku/previs-video/chooser' });
    expect(resource.contents[0]).toMatchObject({ mimeType: RESOURCE_MIME_TYPE, _meta: { 'openai/ui': { preferredDisplayMode: 'inline', availableDisplayModes: ['inline'] } } });
    const tools = (await client.listTools()).tools;
    expect(tools.find((tool) => tool.name === 'previs.video.respond')?._meta?.ui).toMatchObject({ visibility: ['app'] });
    expect(tools.find((tool) => tool.name === 'previs.video.consume')?._meta?.ui).toMatchObject({ visibility: ['model'] });
  });
});

/** A minimal MP4 with one 640×360 video track at 24 fps: only the boxes the recording check reads. */
function fakeMp4(frames: number): Uint8Array {
  const u32 = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const box = (type: string, ...payloads: Buffer[]) => {
    const payload = Buffer.concat(payloads);
    return Buffer.concat([u32(payload.length + 8), Buffer.from(type, 'ascii'), payload]);
  };
  const tkhd = box('tkhd', Buffer.alloc(76), u32(640 * 65536), u32(360 * 65536));
  const mdhd = box('mdhd', Buffer.alloc(12), u32(24), u32(frames), Buffer.alloc(4));
  const hdlr = box('hdlr', Buffer.alloc(8), Buffer.from('vide', 'ascii'), Buffer.alloc(13));
  const stbl = box('stbl', box('stts', Buffer.alloc(4), u32(1), u32(frames), u32(1)), box('stsz', Buffer.alloc(8), u32(frames)));
  const moov = box('moov', box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', stbl))));
  return new Uint8Array(Buffer.concat([box('ftyp', Buffer.from('isom', 'ascii'), u32(512)), moov]));
}
