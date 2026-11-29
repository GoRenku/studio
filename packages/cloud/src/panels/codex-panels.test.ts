import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PANEL_RECORD_LIFETIME } from '@gorenku/studio-codex';
import type { PreviewBindings } from '../agent-tools/media-previews.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { staticAssetsFetcher } from '../testing/static-assets.js';
import { createAssetPanelPages } from './asset-panel-pages.js';
import { openTestCloud, TEST_ORIGIN, type TestAgent, type TestCloud } from '../testing/test-cloud.js';
import { createImagesReferenceThumbnails } from './cloud-panel-media.js';
import { DurablePanelState } from './durable-panel-state.js';

// These panels choose among a Project's own images, so no provider route is involved.
const DAY_MS = 24 * 60 * 60_000;
const CODEX_UI = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };
// Two 1 x 1 PNGs of different colors.
const STILLS = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
].map((base64) => new Uint8Array(Buffer.from(base64, 'base64')));

interface Chooser {
  chooserId: string;
  revision: number;
  candidates: { assetFileId: string; imageUri: string }[];
  choice: unknown;
}

afterEach(() => {
  vi.useRealTimers();
});

async function commands(agent: TestAgent, batch: { args: string[] }[]): Promise<unknown[]> {
  const answer = await agent.call('renku_command', { commands: batch }) as { results: { outcome: string; stdout?: string; stderr?: string }[] };
  for (const result of answer.results) expect(result.outcome, result.stderr).toBe('succeeded');
  return answer.results.map((result) => JSON.parse(result.stdout!));
}

/** Creates and opens a Project, and imports the two stills into it as covers; answers their Asset File ids. */
async function projectWithStills(cloud: TestCloud, agent: TestAgent, projectName: string): Promise<string[]> {
  await commands(agent, [{ args: ['create', projectName, '--title', projectName, '--json'] }, { args: ['project', 'open', projectName, '--json'] }]);
  const ids: string[] = [];
  for (const [index, still] of STILLS.entries()) {
    const { uploads } = await agent.call('renku_upload', { uploads: [{ fileName: `still-${index}.png`, size: still.length }] }) as { uploads: { path: string; uploadUrl: string }[] };
    const sent = await cloud.fetch(uploads[0]!.uploadUrl, { method: 'PUT', body: still, headers: { 'Content-Length': String(still.length) } });
    expect(sent.status).toBe(201);
    const [report] = await commands(agent, [{ args: ['media', 'import', '--purpose', 'project.cover', '--target', 'project', '--source', uploads[0]!.path, '--title', `Still ${index}`, '--json'] }]);
    ids.push((report as { assetFile: { id: string } }).assetFile.id);
  }
  return ids;
}

async function projectObjectName(cloud: TestCloud, projectName: string): Promise<string> {
  const resolved = await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).resolveProject(projectName);
  if (!resolved.ok || !resolved.value) throw new Error(`No project ${projectName}.`);
  return `${cloud.accountId}/${resolved.value.projectId}`;
}

/** The storage of a ProjectObject in the test cloud, to look inside it. */
function objectStorage(cloud: TestCloud, name: string): DurableObjectStorage {
  const namespace = cloud.env.PROJECT_OBJECT as unknown as { instance(name: string): { ctx: DurableObjectState } | undefined };
  return namespace.instance(name)!.ctx.storage;
}

function panelRecordKeys(storage: DurableObjectStorage): string[] {
  return [...storage.kv.list({ prefix: 'panel-record/' })].map(([key]) => key);
}

async function choose(agent: TestAgent, project: string, ids: string[]): Promise<Chooser> {
  const opened = await agent.callRaw('image.edit.target.choose', { project, assetFileIds: ids, suggestedAssetFileId: ids[0] });
  expect(opened.isError, JSON.stringify(opened.structuredContent)).not.toBe(true);
  return (opened.structuredContent as { chooser: Chooser }).chooser;
}

describe('Codex panels in Renku Cloud', () => {
  it('opens a panel in the current Project\'s object, keeps its record across calls, and serves its page and state from there', async () => {
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const ids = await projectWithStills(cloud, codex, 'harbor');
    const chooser = await choose(codex, 'harbor', ids);
    expect(chooser.candidates.map((candidate) => candidate.assetFileId)).toEqual(ids);
    const storage = objectStorage(cloud, await projectObjectName(cloud, 'harbor'));
    expect(panelRecordKeys(storage)).toEqual([`panel-record/image-edit-target-chooser/${chooser.chooserId}`]);

    const page = (await codex.client.readResource({ uri: 'ui://renku/image-edit/target-chooser' })).contents[0] as unknown as { text: string; _meta: { ui: unknown } };
    // The page Studio builds, read from the static assets, not its development entry.
    expect(page.text).toBe(fs.readFileSync(new URL('../../generated/static-assets/codex-panels/image-edit-target-chooser.html', import.meta.url).pathname, 'utf8'));
    expect(page.text).not.toContain('src="/src/');
    expect(page._meta.ui).toEqual({ csp: { connectDomains: ['blob:'], resourceDomains: ['blob:', TEST_ORIGIN] } });
    const state = (await codex.client.readResource({ uri: `renku-image-target://${chooser.chooserId}` })).contents[0] as { text: string };
    expect(JSON.parse(state.text)).toMatchObject({ chooserId: chooser.chooserId, revision: 1, choice: null });

    const responded = await codex.call('image.edit.target.respond', { chooserId: chooser.chooserId, choice: { status: 'chosen', assetFileId: ids[1] } });
    expect(responded).toMatchObject({ chooser: { revision: 2, choice: { status: 'chosen', assetFileId: ids[1] } } });
    expect(await codex.call('image.edit.target.consume', { chooserId: chooser.chooserId })).toEqual({ status: 'chosen', chooserId: chooser.chooserId, project: 'harbor', assetFileId: ids[1] });
    expect(await codex.call('image.edit.target.consume', { chooserId: chooser.chooserId })).toEqual({ status: 'alreadyConsumed', chooserId: chooser.chooserId });
  });

  it('delivers panel media as a one-hour link that the front door serves from R2 with its type and byte ranges', async () => {
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const ids = await projectWithStills(cloud, codex, 'harbor');
    const chooser = await choose(codex, 'harbor', ids);
    const media = (await codex.client.readResource({ uri: chooser.candidates[0]!.imageUri })).contents[0] as { mimeType: string; text: string; _meta: Record<string, string> };
    expect(media.mimeType).toBe('text/uri-list');
    expect(media.text.startsWith(`${TEST_ORIGIN}/cloud/links/media/`)).toBe(true);
    expect(media._meta['renku/mediaMimeType']).toBe('image/png');
    expect(Date.parse(media._meta['renku/mediaExpiresAt']!) - Date.now()).toBeGreaterThan(59 * 60_000);
    const served = await cloud.fetch(media.text);
    expect(served.status).toBe(200);
    expect(served.headers.get('Content-Type')).toBe('image/png');
    expect(served.headers.get('ETag')).toBe(`"${createHash('sha256').update(STILLS[0]!).digest('hex')}"`);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(STILLS[0]);
    const partial = await cloud.fetch(media.text, { headers: { Range: 'bytes=0-7' } });
    expect(partial.status).toBe(206);
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(STILLS[0]!.slice(0, 8));
    expect((await cloud.fetch(`${media.text}x`)).status).toBe(403);
  });

  it('forgets a panel a day after its last use, and the object\'s alarm sweeps its record when due', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-14T09:00:00.000Z') });
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const ids = await projectWithStills(cloud, codex, 'harbor');
    const kept = await choose(codex, 'harbor', ids);
    const forgotten = await choose(codex, 'harbor', ids);
    const name = await projectObjectName(cloud, 'harbor');
    const storage = objectStorage(cloud, name);
    expect(await storage.getAlarm()).toBe(Date.now() + DAY_MS);

    // Past an hour the agent's sign-in would be checked again, so the later messages go to the
    // Project's object the way the front door forwards them, with the session's initialize.
    const project = cloud.env.PROJECT_OBJECT.getByName(name);
    const initialize = { protocolVersion: '2025-06-18', capabilities: CODEX_UI, clientInfo: { name: 'codex-mcp-client', version: '1.0.0' } };
    const forward = async (method: string, params: Record<string, unknown>) => {
      const answered = await unwrapRpc(project.answerPanelRequest(initialize, { jsonrpc: '2.0', id: 7, method, params }));
      return answered as { id: number; result?: { structuredContent?: Record<string, unknown> } };
    };
    vi.setSystemTime(Date.now() + DAY_MS - 60_000);
    // A read is a use: it keeps the record another day.
    expect(await forward('resources/read', { uri: `renku-image-target://${kept.chooserId}` })).toMatchObject({ id: 7, result: { contents: [{ mimeType: 'application/json' }] } });
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect((await forward('tools/call', { name: 'image.edit.target.consume', arguments: { chooserId: forgotten.chooserId } })).result?.structuredContent).toMatchObject({ error: { code: 'CODEX_IMAGE_EDIT_NOT_FOUND' } });
    const read = await forward('resources/read', { uri: `renku-image-target://${kept.chooserId}` }) as unknown as { result: { contents: { text: string }[] } };
    expect(JSON.parse(read.result.contents[0]!.text)).toMatchObject({ chooserId: kept.chooserId, choice: null });
    expect(panelRecordKeys(storage)).toEqual([`panel-record/image-edit-target-chooser/${kept.chooserId}`]);

    vi.setSystemTime(Date.now() + DAY_MS + 60_000);
    await (cloud.env.PROJECT_OBJECT as unknown as { instance(name: string): { alarm(): Promise<void> } }).instance(name)!.alarm();
    expect(panelRecordKeys(storage)).toEqual([]);
  });

  it('sends a panel opening that names another Project to that Project\'s object, and the panel\'s later messages follow it there', async () => {
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const ids = await projectWithStills(cloud, codex, 'tide-mill');
    await projectWithStills(cloud, codex, 'harbor');
    const chooser = await choose(codex, 'tide-mill', ids);
    const tideStorage = objectStorage(cloud, await projectObjectName(cloud, 'tide-mill'));
    const harborStorage = objectStorage(cloud, await projectObjectName(cloud, 'harbor'));
    expect(panelRecordKeys(tideStorage)).toEqual([`panel-record/image-edit-target-chooser/${chooser.chooserId}`]);
    expect(panelRecordKeys(harborStorage)).toEqual([]);
    // harbor is the current Project; the answer names only the panel.
    expect(await codex.call('image.edit.target.respond', { chooserId: chooser.chooserId, choice: { status: 'canceled' } })).toMatchObject({ chooser: { choice: { status: 'canceled' } } });
    expect(await codex.call('image.edit.target.consume', { chooserId: chooser.chooserId })).toEqual({ status: 'canceled', chooserId: chooser.chooserId });
    const unknown = await codex.call('image.edit.target.choose', { project: 'never-made', assetFileIds: ids, suggestedAssetFileId: ids[0] }) as { error: { code: string } };
    expect(unknown.error.code).toBe('CLOUD_PANEL_PROJECT_NOT_FOUND');
  });

  it('tells the agent to open a project when a panel message has none to go to', async () => {
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const answer = await codex.call('image.edit.target.consume', { chooserId: 'never-opened' }) as { error: { code: string; suggestion: string } };
    expect(answer.error.code).toBe('CLOUD_PROJECT_REQUIRED');
    expect(answer.error.suggestion).toContain('["project", "open", "<name>"]');
    await expect(codex.client.readResource({ uri: 'ui://renku/image-edit/target-chooser' })).rejects.toMatchObject({ data: { error: { code: 'CLOUD_PROJECT_REQUIRED' } } });
  });

  it('passes the client\'s own initialize to the Project\'s panel server, so a client that cannot show panels is told so', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect('claude-code');
    const ids = await projectWithStills(cloud, agent, 'harbor');
    const refused = await agent.call('image.edit.target.choose', { project: 'harbor', assetFileIds: ids, suggestedAssetFileId: ids[0] }) as { error: { code: string } };
    expect(refused.error.code).toBe('CODEX_REVIEW_UNSUPPORTED');
  });
});

describe('panel state in a ProjectObject\'s key-value storage', () => {
  it('keeps structured clones, Maps and Sets intact, and refuses an id that is not a plain name', () => {
    const state = new DurablePanelState({ kv: sqliteDurableStorage().kv });
    const records = state.records<{ seen: Set<string>; byId: Map<string, number> }>('board', PANEL_RECORD_LIFETIME);
    records.write('session-1', { seen: new Set(['a']), byId: new Map([['x', 1]]) });
    const restored = records.read('session-1')!;
    expect(restored.seen.has('a')).toBe(true);
    expect(restored.byId.get('x')).toBe(1);
    expect(records.read('../../etc/passwd')).toBeUndefined();
    expect(() => records.write('../escape', { seen: new Set(), byId: new Map() })).toThrow(expect.objectContaining({ code: 'CLOUD_PANEL_RECORD_ID_INVALID' }));
  });

  it('answers when the records it used expire, and sweeps only the expired ones', () => {
    let now = Date.parse('2026-11-14T09:00:00.000Z');
    const state = new DurablePanelState({ kv: sqliteDurableStorage().kv, now: () => now });
    const records = state.records<{ value: number }>('board', PANEL_RECORD_LIFETIME);
    records.write('first', { value: 1 });
    expect(state.takeExpiryDue()).toBe(now + DAY_MS);
    expect(state.takeExpiryDue()).toBeNull();
    now += 60 * 60_000;
    records.write('second', { value: 2 });
    now += DAY_MS - 30 * 60_000;
    expect(state.sweepExpired()).toBe(Date.parse('2026-11-14T09:00:00.000Z') + 60 * 60_000 + DAY_MS);
    expect(records.read('first')).toBeUndefined();
    expect(records.read('second')).toEqual({ value: 2 });
  });
});

describe('panel pages from the Worker\'s static assets', () => {
  /** A static assets folder with Studio's page and the given panel pages folder files. */
  function assetsWith(files: Record<string, string>): Fetcher {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-cloud-assets-'));
    fs.writeFileSync(path.join(folder, 'index.html'), '<!doctype html><title>Studio</title>');
    fs.mkdirSync(path.join(folder, 'codex-panels'));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, 'codex-panels', name), text);
    return staticAssetsFetcher(`${folder}/`);
  }

  it('reads a listed page through the binding', async () => {
    const pages = createAssetPanelPages(assetsWith({ 'pages.json': JSON.stringify({ pages: ['route-chooser'] }), 'route-chooser.html': '<!doctype html><title>Route chooser</title>' }));
    expect(await pages.read('route-chooser')).toBe('<!doctype html><title>Route chooser</title>');
  });

  it('fails clearly, rather than serving Studio\'s page, when the pages are not among the assets', async () => {
    await expect(createAssetPanelPages(assetsWith({})).read('route-chooser')).rejects.toMatchObject({ code: 'CLOUD_PANEL_PAGE_MISSING', message: expect.stringContaining('pages.json') });
    const listed = createAssetPanelPages(assetsWith({ 'pages.json': JSON.stringify({ pages: ['route-chooser'] }), 'route-chooser.html': 'page' }));
    await expect(listed.read('casting-board')).rejects.toMatchObject({ code: 'CLOUD_PANEL_PAGE_MISSING', message: expect.stringContaining('casting-board is not among them') });
  });
});

describe('review reference thumbnails in Renku Cloud', () => {
  const file = { uri: 'renku-reference://review/ref/thumbnail', mimeType: 'image/png', projectName: 'harbor', projectRelativePath: 'inspiration/coco/frame.png' };
  const stored = { kind: 'storedObject' as const, key: 'accounts/a/projects/p/blobs/frame', sha256: 'a'.repeat(64), size: 11, contentType: 'image/png' };
  const notFound = () => Object.assign(new Error('not found'), { code: 'CODEX_REFERENCE_UNAVAILABLE' }) as never;

  it('makes a WebP thumbnail with Cloudflare Images from the stored blob', async () => {
    const bucket = new MemoryBucket();
    await bucket.put(stored.key, 'frame bytes');
    const asked: unknown[] = [];
    const images = {
      input: (stream: ReadableStream<Uint8Array>) => {
        const transformer = {
          transform: (transform: unknown) => (asked.push(transform), transformer),
          output: async (output: unknown) => {
            asked.push(output, new TextDecoder().decode(await new Response(stream).arrayBuffer()));
            return { image: () => new Response('webp bytes').body!, contentType: () => 'image/webp' };
          },
        };
        return transformer;
      },
    } as unknown as ImagesBinding;
    const thumbnails = createImagesReferenceThumbnails({ bucket: bucket as unknown as R2Bucket, bindings: { IMAGES: images } });
    const thumbnail = await thumbnails.create({ file: { ...file, delivery: stored }, maxEdge: 256, notFound });
    expect(new TextDecoder().decode(thumbnail)).toBe('webp bytes');
    expect(asked).toEqual([{ width: 256, height: 256, fit: 'scale-down' }, { format: 'image/webp', quality: 70 }, 'frame bytes']);
  });

  it('fails as renku_view does on a deploy without the Images binding', async () => {
    const thumbnails = createImagesReferenceThumbnails({ bucket: new MemoryBucket() as unknown as R2Bucket, bindings: {} satisfies PreviewBindings });
    await expect(thumbnails.create({ file: { ...file, delivery: stored }, maxEdge: 256, notFound })).rejects.toMatchObject({ code: 'CLOUD_VIEW_IMAGES_UNAVAILABLE' });
  });
});
