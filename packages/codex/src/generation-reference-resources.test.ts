import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { createLocalProviderAvailabilityReader, createProjectDataService, initRenkuConfig } from '@gorenku/studio-core/server';
import type { GenerationReview, GenerationReviewReference } from './client.js';
import { createFakeCostEstimator } from './testing/fake-cost-estimator.js';
import { FICTIONAL_PROVIDER_CATALOG } from './testing/fictional-provider-catalog.js';
import { createCodexServer } from './server.js';
import { PanelStateFolder } from './panel-sessions/panel-state-files.js';
import { createResourceBlobMediaDelivery, type PanelMediaDelivery, type PanelMediaFile } from './panel-sessions/media-delivery.js';
import { createSharpReferenceThumbnails, type ReferenceThumbnails } from './reference-thumbnails.js';
import { testPanelPages } from './testing/panel-runtime.js';

const LINK_ORIGIN = 'https://links.renku.test';
const EXPIRES_AT = '2026-11-12T13:00:00.000Z';
const REVIEW_FILE = 'tmp/operations/media-generation/reference.json';

let root: string;
let homeDir: string;
let pixels: Buffer;
const connections: Array<{ client: Client; server: ReturnType<typeof createCodexServer> }> = [];

/** A runtime that delivers every file by a fictional link and makes fixed thumbnails, recording which files each was asked for. */
function fictionalLinkDelivery() {
  const delivered: Array<{ method: 'deliver' | 'thumbnail'; file: PanelMediaFile }> = [];
  const delivery: PanelMediaDelivery = {
    resourceDomains: [LINK_ORIGIN],
    async deliver(file) {
      delivered.push({ method: 'deliver', file });
      return { kind: 'link', url: `${LINK_ORIGIN}/media/${delivered.length}`, expiresAt: EXPIRES_AT };
    },
  };
  const thumbnails: ReferenceThumbnails = {
    async create({ file }) {
      delivered.push({ method: 'thumbnail', file });
      return new TextEncoder().encode('thumbnail');
    },
  };
  return { delivery, thumbnails, delivered };
}

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-codex-references-'));
  homeDir = path.join(root, 'home');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  const service = createProjectDataService();
  await service.createMovieProject({ homeDir, projectName: 'movie', title: 'Reference delivery fixture' });
  const { folder } = await service.createInspirationFolder({ homeDir, projectName: 'movie', name: 'Coco' });
  pixels = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#808080' } }).png().toBuffer();
  await service.writeInspirationImage({ homeDir, projectName: 'movie', folderId: folder.id, fileName: 'frame.png', contents: pixels });
  const reviewFile = path.join(root, 'movies/movie', REVIEW_FILE);
  await fs.mkdir(path.dirname(reviewFile), { recursive: true });
  await fs.writeFile(reviewFile, JSON.stringify({
    provider: 'acme-images', model: 'image-model', mediaKind: 'image', prompt: 'Reference appearance',
    request: { image: { $file: `${folder.projectRelativePath}/frame.png`, reviewLabel: 'Coco appearance' }, resolution: '2K' },
  }));
});

afterAll(async () => {
  for (const { client, server } of connections) {
    await client.close();
    await server.close();
  }
  if (root) await fs.rm(root, { recursive: true, force: true });
});

async function connect(panelMediaDelivery: PanelMediaDelivery, referenceThumbnails: ReferenceThumbnails = createSharpReferenceThumbnails()): Promise<Client> {
  const html = path.join(root, 'app.html');
  await fs.writeFile(html, '<!doctype html><html><body>Reference delivery fixture</body></html>');
  const server = createCodexServer({
    version: '0.1.24', panelPages: testPanelPages(html),
    costEstimator: createFakeCostEstimator(), providerCatalog: FICTIONAL_PROVIDER_CATALOG, providerAvailability: createLocalProviderAvailabilityReader({ homeDir, providerCatalog: FICTIONAL_PROVIDER_CATALOG }), homeDir, panelState: new PanelStateFolder(await fs.mkdtemp(path.join(root, 'panel-state-'))), panelMediaDelivery, referenceThumbnails,
  });
  const client = new Client({ name: 'codex-mcp-client', version: '1.0.0', title: 'Codex' }, {
    capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [RESOURCE_MIME_TYPE] } } },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  connections.push({ client, server });
  return client;
}

async function openReference(client: Client): Promise<GenerationReviewReference> {
  const opened = await client.callTool({ name: 'generation.review', arguments: {
    project: 'movie',
    generationType: 'image',
    requests: [{
      reviewFile: REVIEW_FILE,
      routes: [{ provider: 'acme-images', providerLabel: 'Acme Images', model: 'image-model', label: 'Image model', mediaKind: 'image' }],
      controls: { groups: [{ label: 'Image settings', fields: [{ key: '/resolution', label: 'Resolution', kind: 'enum', required: true, initialValue: '2K', options: [{ label: '2K', value: '2K' }] }] }] },
    }],
  } });
  expect(opened.isError).not.toBe(true);
  return (opened.structuredContent as { review: GenerationReview }).review.requests[0]!.preview.references[0]!;
}

describe('review references through panel media delivery', () => {
  it('sends a reference as its bytes and its thumbnail as a small WebP image through blob delivery', async () => {
    const client = await connect(createResourceBlobMediaDelivery());
    const reference = await openReference(client);
    expect(await client.readResource({ uri: reference.resourceUri })).toEqual({ contents: [{ uri: reference.resourceUri, mimeType: 'image/png', blob: pixels.toString('base64') }] });
    const thumbnail = (await client.readResource({ uri: reference.thumbnailUri! })).contents[0] as { mimeType: string; blob: string };
    expect(thumbnail.mimeType).toBe('image/webp');
    expect((await sharp(Buffer.from(thumbnail.blob, 'base64')).metadata()).format).toBe('webp');
  });

  it('G1: a cloud review reference arrives as a link carrying the media type and expiry, and its thumbnail as the runtime\'s small WebP image', async () => {
    const { delivery, thumbnails, delivered } = fictionalLinkDelivery();
    const client = await connect(delivery, thumbnails);
    const reference = await openReference(client);
    expect(await client.readResource({ uri: reference.resourceUri })).toEqual({ contents: [{
      uri: reference.resourceUri, mimeType: 'text/uri-list', text: `${LINK_ORIGIN}/media/1`,
      _meta: { 'renku/mediaMimeType': 'image/png', 'renku/mediaExpiresAt': EXPIRES_AT },
    }] });
    expect(await client.readResource({ uri: reference.thumbnailUri! })).toEqual({ contents: [{
      uri: reference.thumbnailUri, mimeType: 'image/webp', blob: Buffer.from('thumbnail').toString('base64'),
    }] });
    expect(delivered.map(({ method, file }) => ({ method, projectName: file.projectName, path: file.projectRelativePath }))).toEqual([
      { method: 'deliver', projectName: 'movie', path: expect.stringMatching(/\/frame\.png$/) },
      { method: 'thumbnail', projectName: 'movie', path: expect.stringMatching(/\/frame\.png$/) },
    ]);
  });

  it('G1: the review panel allows the origin its reference links come from', async () => {
    const client = await connect(fictionalLinkDelivery().delivery);
    const resource = await client.readResource({ uri: 'ui://renku/generation-review' });
    expect(resource.contents[0]?._meta?.ui).toEqual({ csp: { connectDomains: ['blob:'], resourceDomains: ['blob:', LINK_ORIGIN] } });
  });

  it('reports an undeclared reference without asking the delivery for anything', async () => {
    const { delivery, thumbnails, delivered } = fictionalLinkDelivery();
    const client = await connect(delivery, thumbnails);
    const reference = await openReference(client);
    await expect(client.readResource({ uri: reference.resourceUri.replace(/[^/]+$/, 'undeclared') }))
      .rejects.toMatchObject({ data: { error: { code: 'CODEX_REFERENCE_UNAVAILABLE' } } });
    expect(delivered).toEqual([]);
  });
});
