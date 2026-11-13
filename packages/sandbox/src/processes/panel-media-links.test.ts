import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createCodexServer, type PanelMediaFile } from '@gorenku/studio-codex';
import { initRenkuConfig } from '@gorenku/studio-core/server';
import { createProviderComposition } from '@gorenku/studio-cli/runtime-composition';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LinksClient } from '../links/links-client.js';
import { createCloudPanelMediaDelivery } from './panel-media-links.js';

const PUBLIC_ORIGIN = 'https://renku.example';
const EXPIRES_AT = '2026-11-12T13:00:00.000Z';

/** The front door's links API, answering every media link request from the public origin. */
class RecordingLinks extends LinksClient {
  readonly requests: Array<{ path: string; body: unknown }> = [];

  protected override async post(requestPath: string, body: unknown): Promise<unknown> {
    this.requests.push({ path: requestPath, body });
    return { url: `${PUBLIC_ORIGIN}/cloud/links/media/token-${this.requests.length}`, expiresAt: EXPIRES_AT };
  }
}

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-panel-media-links-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function projectFile(projectRelativePath: string, mimeType: string, bytes = 64): Promise<PanelMediaFile> {
  const absolutePath = path.join(root, 'movie', projectRelativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, Buffer.alloc(bytes, 1));
  return { uri: `renku-panel://session/media/${encodeURIComponent(projectRelativePath)}`, absolutePath, mimeType, projectName: 'movie', projectRelativePath };
}

const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const notFound = () => new StructuredError({ code: 'CODEX_PANEL_MEDIA_NOT_FOUND', message: 'This panel media is not available.' });

describe('cloud panel media delivery', () => {
  it('G1: every panel media file, whatever its kind or size, reaches the panel as a link with its type and expiry', async () => {
    const links = new RecordingLinks();
    const delivery = createCloudPanelMediaDelivery(links, PUBLIC_ORIGIN);
    const files = [
      await projectFile('casting/still.png', 'image/png'),
      await projectFile('previs/take.mp4', 'video/mp4', 1024),
      await projectFile('dialogue/line.mp3', 'audio/mpeg'),
    ];
    const results = [];
    for (const file of files) results.push(await delivery.deliver(file, notFound));
    expect(results.map((result) => result.contents)).toEqual(files.map((file, index) => [{
      uri: file.uri, mimeType: 'text/uri-list', text: `${PUBLIC_ORIGIN}/cloud/links/media/token-${index + 1}`,
      _meta: { 'renku/mediaMimeType': file.mimeType, 'renku/mediaExpiresAt': EXPIRES_AT },
    }]));
    expect(links.requests).toEqual(files.map((file) => ({ path: '/media', body: { projectName: 'movie', path: file.projectRelativePath } })));
  });

  it('G1: a review reference thumbnail stays a small inline image and asks for no link', async () => {
    const links = new RecordingLinks();
    const file = await projectFile('inspiration/frame.png', 'image/png');
    await fs.writeFile(file.absolutePath, Buffer.from(ONE_PIXEL_PNG, 'base64'));
    const result = await createCloudPanelMediaDelivery(links, PUBLIC_ORIGIN).deliverThumbnail(file, notFound);
    expect(result.contents).toEqual([{ uri: file.uri, mimeType: 'image/webp', blob: expect.any(String) }]);
    expect(links.requests).toEqual([]);
  });

  it('fails with the panel\'s own error and asks for no link when the file is gone', async () => {
    const links = new RecordingLinks();
    const file = await projectFile('casting/still.png', 'image/png');
    await fs.rm(file.absolutePath);
    await expect(createCloudPanelMediaDelivery(links, PUBLIC_ORIGIN).deliver(file, notFound)).rejects.toMatchObject({ code: 'CODEX_PANEL_MEDIA_NOT_FOUND' });
    expect(links.requests).toEqual([]);
  });

  it('G1: the review and every panel allow the front door origin that serves their links', async () => {
    const homeDir = path.join(root, 'home');
    await initRenkuConfig(path.join(root, 'movies'), { homeDir });
    const html = path.join(root, 'panel.html');
    await fs.writeFile(html, '<!doctype html><html><body>Panel</body></html>');
    const server = createCodexServer({
      version: '0.0.0', generationReviewHtml: html, dialogueDirectionHtml: html, imageEditHtml: html, imageEditTargetChooserHtml: html, previsVideoChooserHtml: html,
      routeChooserHtml: html, castingRoundHtml: html, castingBoardHtml: html, castingWardrobeHtml: html,
      costEstimator: { estimate: async () => { throw new Error('Nothing is priced in this test.'); } },
      ...createProviderComposition({ homeDir }),
      panelStateFolder: path.join(root, 'panel-state'), panelMediaDelivery: createCloudPanelMediaDelivery(new RecordingLinks(), PUBLIC_ORIGIN), homeDir,
    });
    const client = new Client({ name: 'codex-mcp-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const panels = (await client.listResources()).resources.map((resource) => resource.uri).filter((uri) => uri.startsWith('ui://'));
      expect(panels).toContain('ui://renku/generation-review');
      for (const uri of panels) {
        const resource = await client.readResource({ uri });
        expect(resource.contents[0]?._meta?.ui, uri).toEqual({ csp: { connectDomains: ['blob:'], resourceDomains: ['blob:', PUBLIC_ORIGIN] } });
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});
