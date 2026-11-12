import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { LinksClient, type PendingUpload, type UploadPlacement } from '../../../src/links/links-client.js';
import { mediaFileRoute } from '../../../src/processes/media-file-route.js';
import { readBody, readJsonBody, sendBytes, sendError, sendJson, startLoopbackServer } from './loopback-server.js';
import type { MemoryStorage } from './memory-storage.js';

const LINK_LIFETIME_MS = 60 * 60 * 1000;
const PROVIDER_INPUT_LINK_LIFETIME_MS = 24 * LINK_LIFETIME_MS;

type LinkGrant =
  | { kind: 'media'; projectName: string; path: string; expiresAt: number }
  | { kind: 'download'; projectId: string; hash: string; fileName: string; expiresAt: number }
  | { kind: 'provider-input'; projectId: string; hash: string; fileName: string; contentType: string; expiresAt: number }
  | { kind: 'upload'; projectName: string; fileName: string; size: number; placement: UploadPlacement; expiresAt: number };

/**
 * The front door's links service, in memory, behind the sandbox's own
 * LinksClient. Its links are served on loopback with byte ranges, so a
 * scenario fetches a link URL exactly as an agent would.
 */
export interface MemoryLinks {
  client: LinksClient;
  /** Where links are served, for the panels' resource domain. */
  origin: string;
  /** Uploads that arrived and wait to be pulled into a project. */
  pendingUploads(): PendingUpload[];
  close(): Promise<void>;
}

interface LinksState {
  origin: string;
  storage: MemoryStorage;
  grants: Map<string, LinkGrant>;
  pending: Map<string, { upload: PendingUpload; bytes: Buffer }>;
}

interface LinksCall {
  state: LinksState;
  request: IncomingMessage;
  response: ServerResponse;
  params: Record<string, string>;
}

type LinksRoute = { method: string; pattern: RegExp; handle: (call: LinksCall) => Promise<void> };

/** The links API the sandbox calls, then the link URLs agents fetch. */
const LINKS_ROUTES: readonly LinksRoute[] = [
  { method: 'POST', pattern: /^\/api\/media$/, handle: createMediaLink },
  { method: 'POST', pattern: /^\/api\/downloads$/, handle: createDownloadLink },
  { method: 'POST', pattern: /^\/api\/provider-inputs$/, handle: createProviderInputLink },
  { method: 'POST', pattern: /^\/api\/uploads$/, handle: createUploadLink },
  { method: 'POST', pattern: /^\/api\/uploads\/from-url$/, handle: fetchIntoUploads },
  { method: 'GET', pattern: /^\/api\/uploads$/, handle: async ({ state, response }) => sendJson(response, 200, { uploads: [...state.pending.values()].map((entry) => entry.upload) }) },
  { method: 'GET', pattern: /^\/api\/uploads\/(?<key>.+)$/, handle: readPendingUpload },
  { method: 'DELETE', pattern: /^\/api\/uploads\/(?<key>.+)$/, handle: async ({ state, response, params }) => {
    state.pending.delete(decodeKey(params.key!));
    response.writeHead(204);
    response.end();
  } },
  { method: 'GET', pattern: /^\/cloud\/links\/media\/(?<token>[^/]+)$/, handle: serveMediaLink },
  { method: 'GET', pattern: /^\/cloud\/links\/download\/(?<token>[^/]+)$/, handle: serveDownloadLink },
  { method: 'GET', pattern: /^\/cloud\/links\/provider-input\/(?<token>[^/]+)$/, handle: serveProviderInputLink },
  { method: 'PUT', pattern: /^\/cloud\/links\/upload\/(?<token>[^/]+)$/, handle: receiveUpload },
];

/** Media links are served by the sandbox's own media file route; download links read stored files from `storage`. */
export async function startMemoryLinks(options: { storage: MemoryStorage }): Promise<MemoryLinks> {
  const state: LinksState = { origin: '', storage: options.storage, grants: new Map(), pending: new Map() };
  const server = await startLoopbackServer(async (request, response, url) => {
    for (const candidate of LINKS_ROUTES) {
      const match = candidate.method === request.method ? candidate.pattern.exec(url.pathname) : null;
      if (match) {
        await candidate.handle({ state, request, response, params: { ...match.groups } });
        return;
      }
    }
    sendError(response, 404, 'FRONT_DOOR_LINKS_ENDPOINT_UNKNOWN', `No links endpoint for ${request.method} ${url.pathname}.`);
  });
  state.origin = server.origin;
  return {
    client: new LinksClient(`${server.origin}/api`),
    origin: server.origin,
    pendingUploads: () => [...state.pending.values()].map((entry) => entry.upload),
    close: () => server.close(),
  };
}

function signLink(state: LinksState, grant: LinkGrant): { url: string; expiresAt: string } {
  const token = randomUUID();
  state.grants.set(token, grant);
  return { url: `${state.origin}/cloud/links/${grant.kind}/${token}`, expiresAt: new Date(grant.expiresAt).toISOString() };
}

function readGrant<K extends LinkGrant['kind']>(call: LinksCall, kind: K): Extract<LinkGrant, { kind: K }> | null {
  const grant = call.state.grants.get(call.params.token!);
  if (!grant || grant.kind !== kind || grant.expiresAt < Date.now()) {
    sendError(call.response, 403, 'FRONT_DOOR_LINK_INVALID', 'This link is not valid or has expired.');
    return null;
  }
  return grant as Extract<LinkGrant, { kind: K }>;
}

async function createMediaLink({ state, request, response }: LinksCall): Promise<void> {
  const body = await readJsonBody<{ projectName?: string; path?: string }>(request);
  if (!body.projectName || !body.path || body.path.startsWith('/') || body.path.split('/').includes('..')) {
    sendError(response, 400, 'FRONT_DOOR_LINKS_REQUEST_INVALID', 'A media link needs { projectName, path } with a project-relative path.');
    return;
  }
  sendJson(response, 200, signLink(state, { kind: 'media', projectName: body.projectName, path: body.path, expiresAt: Date.now() + LINK_LIFETIME_MS }));
}

async function createDownloadLink({ state, request, response }: LinksCall): Promise<void> {
  const body = await readJsonBody<{ projectId?: string; hash?: string; fileName?: string }>(request);
  if (!body.projectId || !body.hash || !body.fileName) {
    sendError(response, 400, 'FRONT_DOOR_LINKS_REQUEST_INVALID', 'A download link needs { projectId, hash, fileName }.');
    return;
  }
  if (!state.storage.storedFile(body.projectId, body.hash)) {
    sendError(response, 400, 'FRONT_DOOR_DOWNLOAD_NOT_STORED', 'Store the file before asking for its download link.');
    return;
  }
  sendJson(response, 200, signLink(state, { kind: 'download', projectId: body.projectId, hash: body.hash, fileName: body.fileName, expiresAt: Date.now() + LINK_LIFETIME_MS }));
}

/** A 24-hour link served with the content type in its grant, as the front door's provider-input links are. */
async function createProviderInputLink({ state, request, response }: LinksCall): Promise<void> {
  const body = await readJsonBody<{ projectId?: string; hash?: string; fileName?: string; contentType?: string }>(request);
  if (!body.projectId || !body.hash || !body.fileName || !body.contentType) {
    sendError(response, 400, 'FRONT_DOOR_LINKS_REQUEST_INVALID', 'A provider-input link needs { projectId, hash, fileName, contentType }.');
    return;
  }
  if (!state.storage.storedFile(body.projectId, body.hash)) {
    sendError(response, 400, 'FRONT_DOOR_DOWNLOAD_NOT_STORED', 'Store the file before asking for its link.');
    return;
  }
  sendJson(response, 200, signLink(state, { kind: 'provider-input', projectId: body.projectId, hash: body.hash, fileName: body.fileName, contentType: body.contentType, expiresAt: Date.now() + PROVIDER_INPUT_LINK_LIFETIME_MS }));
}

async function createUploadLink({ state, request, response }: LinksCall): Promise<void> {
  const body = await readJsonBody<{ projectName?: string; fileName?: string; size?: number } & Partial<UploadPlacement>>(request);
  const placement = readPlacement(body);
  if (!body.projectName || !body.fileName || !Number.isSafeInteger(body.size) || body.size! <= 0 || !placement) {
    sendError(response, 400, 'FRONT_DOOR_LINKS_REQUEST_INVALID', 'An upload link needs { projectName, fileName, size, folder, unpack }.');
    return;
  }
  const link = signLink(state, { kind: 'upload', projectName: body.projectName, fileName: sanitizeFileName(body.fileName), size: body.size!, placement, expiresAt: Date.now() + LINK_LIFETIME_MS });
  sendJson(response, 200, { uploadUrl: link.url, expiresAt: link.expiresAt });
}

/** Fetches an address into pending uploads. Unlike the front door, loopback addresses are allowed, so the fake provider's results can be fetched. */
async function fetchIntoUploads({ state, request, response }: LinksCall): Promise<void> {
  const body = await readJsonBody<{ url: string; projectName: string; fileName?: string } & Partial<UploadPlacement>>(request);
  const placement = readPlacement(body);
  if (!placement) {
    sendError(response, 400, 'FRONT_DOOR_LINKS_REQUEST_INVALID', 'Fetching into uploads needs { url, projectName, fileName?, folder, unpack }.');
    return;
  }
  const fetched = await fetch(body.url);
  if (!fetched.ok) {
    sendError(response, 400, 'FRONT_DOOR_UPLOAD_FETCH_FAILED', `The address answered ${fetched.status}.`);
    return;
  }
  const bytes = Buffer.from(await fetched.arrayBuffer());
  const fileName = sanitizeFileName(body.fileName ?? decodeURIComponent(new URL(body.url).pathname.split('/').pop() ?? ''));
  sendJson(response, 200, { upload: addPending(state, body.projectName, fileName, placement, bytes) });
}

function readPlacement(body: Partial<UploadPlacement>): UploadPlacement | null {
  return typeof body.folder === 'string' && typeof body.unpack === 'boolean' ? { folder: body.folder, unpack: body.unpack } : null;
}

async function readPendingUpload({ state, request, response, params }: LinksCall): Promise<void> {
  const entry = state.pending.get(decodeKey(params.key!));
  if (!entry) {
    sendError(response, 400, 'FRONT_DOOR_UPLOAD_NOT_FOUND', `No pending upload ${params.key}.`);
    return;
  }
  sendBytes(request, response, entry.bytes, { 'Content-Type': 'application/octet-stream' });
}

/** As the front door does, a media link is answered by the sandbox's GET /media-file, byte ranges included. */
async function serveMediaLink(call: LinksCall): Promise<void> {
  const grant = readGrant(call, 'media');
  if (!grant) {
    return;
  }
  call.request.url = `/media-file?${new URLSearchParams({ project: grant.projectName, path: grant.path }).toString()}`;
  await mediaFileRoute()(call.request, call.response);
}

async function serveDownloadLink(call: LinksCall): Promise<void> {
  const grant = readGrant(call, 'download');
  if (grant) {
    serveStoredFile(call, grant, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${grant.fileName}"` });
  }
}

async function serveProviderInputLink(call: LinksCall): Promise<void> {
  const grant = readGrant(call, 'provider-input');
  if (grant) {
    serveStoredFile(call, grant, { 'Content-Type': grant.contentType, 'Content-Disposition': `inline; filename="${grant.fileName}"` });
  }
}

function serveStoredFile(call: LinksCall, grant: { projectId: string; hash: string }, headers: Record<string, string>): void {
  const bytes = call.state.storage.storedFile(grant.projectId, grant.hash);
  if (!bytes) {
    sendError(call.response, 404, 'FRONT_DOOR_DOWNLOAD_NOT_FOUND', 'This file is no longer in storage.');
    return;
  }
  sendBytes(call.request, call.response, bytes, headers);
}

async function receiveUpload(call: LinksCall): Promise<void> {
  const grant = readGrant(call, 'upload');
  if (!grant) {
    return;
  }
  const bytes = await readBody(call.request);
  if (bytes.length !== grant.size) {
    sendError(call.response, 400, 'FRONT_DOOR_UPLOAD_SIZE_MISMATCH', `This link expects exactly ${grant.size} bytes.`);
    return;
  }
  addPending(call.state, grant.projectName, grant.fileName, grant.placement, bytes);
  sendJson(call.response, 201, { uploaded: grant.fileName, size: bytes.length });
}

function addPending(state: LinksState, projectName: string, fileName: string, placement: UploadPlacement, bytes: Buffer): PendingUpload {
  const upload: PendingUpload = { key: `${projectName}/${randomUUID()}/${fileName}`, projectName, fileName, size: bytes.length, ...placement };
  state.pending.set(upload.key, { upload, bytes });
  return upload;
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^A-Za-z0-9._ -]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 200) || 'upload';
}

function decodeKey(value: string): string {
  return value.split('/').map((segment) => decodeURIComponent(segment)).join('/');
}
