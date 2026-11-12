import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StorageClient, type SaveRecord } from '../../../src/saver/storage-client.js';
import { readBody, readJsonBody, sendBytes, sendError, sendJson, startLoopbackServer } from './loopback-server.js';

/**
 * The front door's account storage, in memory, behind the sandbox's own
 * StorageClient: stored files by SHA-256 (with byte ranges), saves, temporary
 * files and the settings archive.
 */
export interface MemoryStorage {
  client: StorageClient;
  /** The bytes stored for a project under a SHA-256, as a download link serves them. */
  storedFile(projectId: string, hash: string): Buffer | undefined;
  close(): Promise<void>;
}

interface StorageState {
  storedFiles: Map<string, Buffer>;
  partUploads: Map<string, Map<number, Buffer>>;
  savePieces: Map<string, Buffer>;
  saves: Map<string, SaveRecord[]>;
  temporaryFiles: Map<string, { bytes: Buffer; modifiedAt: string }>;
  settings: Buffer | null;
}

interface StorageCall {
  state: StorageState;
  request: IncomingMessage;
  response: ServerResponse;
  params: Record<string, string>;
}

type StorageRoute = { method: string; pattern: RegExp; handle: (call: StorageCall) => Promise<void> };

const PROJECT = '/projects/(?<projectId>[^/]+)';
const STORED_FILE = `${PROJECT}/stored-files/(?<hash>[^/]+)`;
const SAVE = `${PROJECT}/saves/(?<saveId>[^/]+)`;

const STORAGE_ROUTES: readonly StorageRoute[] = [
  { method: 'GET', pattern: route('/projects'), handle: async ({ state, response }) => sendJson(response, 200, { projects: listProjects(state) }) },
  { method: 'HEAD', pattern: route(STORED_FILE), handle: async ({ state, response, params }) => headStoredFile(state, response, params) },
  { method: 'GET', pattern: route(STORED_FILE), handle: getStoredFile },
  { method: 'PUT', pattern: route(STORED_FILE), handle: putStoredFile },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads`), handle: createPartUpload },
  { method: 'PUT', pattern: route(`${STORED_FILE}/uploads/(?<uploadId>[^/]+)/parts/(?<part>[0-9]{1,5})`), handle: putPart },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads/(?<uploadId>[^/]+)/complete`), handle: completePartUpload },
  { method: 'GET', pattern: route(`${PROJECT}/saves`), handle: async ({ state, response, params }) => sendJson(response, 200, { saves: state.saves.get(params.projectId!) ?? [] }) },
  { method: 'GET', pattern: route(`${PROJECT}/saves/latest`), handle: async ({ state, response, params }) => sendJson(response, 200, { latest: latestSave(state, params.projectId!) }) },
  { method: 'PUT', pattern: route(`${SAVE}/(?<piece>database|file-list)`), handle: async ({ state, request, response, params }) => {
    state.savePieces.set(savePieceKey(params), await readBody(request));
    sendJson(response, 201, { stored: params.piece });
  } },
  { method: 'GET', pattern: route(`${SAVE}/(?<piece>database|file-list)`), handle: getSavePiece },
  { method: 'POST', pattern: route(`${SAVE}/record`), handle: recordSave },
  { method: 'GET', pattern: route(`${PROJECT}/temporary-files`), handle: async ({ state, response, params }) => sendJson(response, 200, { files: listTemporaryFiles(state, params.projectId!) }) },
  { method: 'PUT', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: async ({ state, request, response, params }) => {
    state.temporaryFiles.set(temporaryKey(params), { bytes: await readBody(request), modifiedAt: String(request.headers['x-renku-modified-at'] ?? new Date().toISOString()) });
    sendJson(response, 201, { stored: decodePath(params.path!) });
  } },
  { method: 'GET', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: getTemporaryFile },
  { method: 'DELETE', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: async ({ state, response, params }) => {
    state.temporaryFiles.delete(temporaryKey(params));
    sendJson(response, 200, { deleted: decodePath(params.path!) });
  } },
  { method: 'PUT', pattern: route('/settings'), handle: async ({ state, request, response }) => {
    state.settings = await readBody(request);
    sendJson(response, 201, { stored: 'settings' });
  } },
  { method: 'GET', pattern: route('/settings'), handle: async ({ state, request, response }) => {
    if (!state.settings) {
      sendError(response, 404, 'FRONT_DOOR_STORAGE_NOT_FOUND', 'No settings archive is stored.');
      return;
    }
    sendBytes(request, response, state.settings, { 'Content-Type': 'application/octet-stream' });
  } },
];

export async function startMemoryStorage(): Promise<MemoryStorage> {
  const state: StorageState = { storedFiles: new Map(), partUploads: new Map(), savePieces: new Map(), saves: new Map(), temporaryFiles: new Map(), settings: null };
  const server = await startLoopbackServer(async (request, response, url) => {
    for (const candidate of STORAGE_ROUTES) {
      const match = candidate.method === request.method ? candidate.pattern.exec(url.pathname) : null;
      if (match) {
        await candidate.handle({ state, request, response, params: { ...match.groups } });
        return;
      }
    }
    sendError(response, 404, 'FRONT_DOOR_STORAGE_ENDPOINT_UNKNOWN', `No storage endpoint for ${request.method} ${url.pathname}.`);
  });
  return {
    client: new StorageClient(server.origin),
    storedFile: (projectId, hash) => state.storedFiles.get(`${projectId}/${hash}`),
    close: () => server.close(),
  };
}

function route(pattern: string): RegExp {
  return new RegExp(`^${pattern}$`);
}

function listProjects(state: StorageState): { projectId: string; latest: SaveRecord | null }[] {
  const keys = [...state.storedFiles.keys(), ...state.temporaryFiles.keys(), ...state.saves.keys()];
  const projectIds = [...new Set(keys.map((key) => key.split('/')[0]!))].sort();
  return projectIds.map((projectId) => ({ projectId, latest: latestSave(state, projectId) }));
}

function latestSave(state: StorageState, projectId: string): SaveRecord | null {
  return state.saves.get(projectId)?.at(-1) ?? null;
}

async function headStoredFile(state: StorageState, response: ServerResponse, params: Record<string, string>): Promise<void> {
  const bytes = state.storedFiles.get(`${params.projectId}/${params.hash}`);
  response.writeHead(bytes ? 200 : 404, bytes ? { 'Content-Length': String(bytes.length) } : {});
  response.end();
}

async function getStoredFile({ state, request, response, params }: StorageCall): Promise<void> {
  const bytes = state.storedFiles.get(`${params.projectId}/${params.hash}`);
  if (!bytes) {
    sendError(response, 404, 'FRONT_DOOR_STORAGE_NOT_FOUND', `Stored file ${params.hash} is not in storage.`);
    return;
  }
  sendBytes(request, response, bytes, { 'Content-Type': 'application/octet-stream' });
}

/** Stored files are named by their SHA-256 and written once, as R2 checks them. */
async function putStoredFile({ state, request, response, params }: StorageCall): Promise<void> {
  const key = `${params.projectId}/${params.hash}`;
  const bytes = await readBody(request);
  if (state.storedFiles.has(key)) {
    sendJson(response, 200, { stored: 'existing' });
    return;
  }
  if (createHash('sha256').update(bytes).digest('hex') !== params.hash) {
    sendError(response, 422, 'FRONT_DOOR_STORAGE_PUT_REFUSED', `Storage refused stored file ${params.hash}: its content does not match its SHA-256.`);
    return;
  }
  state.storedFiles.set(key, bytes);
  sendJson(response, 201, { stored: 'new' });
}

async function createPartUpload({ state, response, params }: StorageCall): Promise<void> {
  if (state.storedFiles.has(`${params.projectId}/${params.hash}`)) {
    sendJson(response, 200, { stored: 'existing' });
    return;
  }
  const uploadId = `upload-${state.partUploads.size + 1}`;
  state.partUploads.set(`${params.projectId}/${params.hash}/${uploadId}`, new Map());
  sendJson(response, 201, { uploadId });
}

async function putPart({ state, request, response, params }: StorageCall): Promise<void> {
  const parts = state.partUploads.get(`${params.projectId}/${params.hash}/${params.uploadId}`);
  if (!parts) {
    sendError(response, 404, 'FRONT_DOOR_STORAGE_NOT_FOUND', `Upload ${params.uploadId} is not open.`);
    return;
  }
  const partNumber = Number(params.part);
  parts.set(partNumber, await readBody(request));
  sendJson(response, 200, { partNumber, etag: `etag-${partNumber}` });
}

async function completePartUpload({ state, request, response, params }: StorageCall): Promise<void> {
  const uploadKey = `${params.projectId}/${params.hash}/${params.uploadId}`;
  const parts = state.partUploads.get(uploadKey);
  const { parts: listed } = await readJsonBody<{ parts: { partNumber: number }[] }>(request);
  if (!parts || listed.some((part) => !parts.has(part.partNumber))) {
    sendError(response, 400, 'FRONT_DOOR_STORAGE_REQUEST_INVALID', `Upload ${params.uploadId} is missing parts.`);
    return;
  }
  state.partUploads.delete(uploadKey);
  state.storedFiles.set(`${params.projectId}/${params.hash}`, Buffer.concat(listed.map((part) => parts.get(part.partNumber)!)));
  sendJson(response, 201, { stored: 'new' });
}

function savePieceKey(params: Record<string, string>): string {
  return `${params.projectId}/${params.saveId}/${params.piece}`;
}

async function getSavePiece({ state, request, response, params }: StorageCall): Promise<void> {
  const bytes = state.savePieces.get(savePieceKey(params));
  if (!bytes) {
    sendError(response, 404, 'FRONT_DOOR_STORAGE_NOT_FOUND', `Save ${params.saveId} has no ${params.piece}.`);
    return;
  }
  sendBytes(request, response, bytes, { 'Content-Type': 'application/octet-stream' });
}

/** Records a save only when every piece is stored and `latest` is still what the Saver expects. */
async function recordSave({ state, request, response, params }: StorageCall): Promise<void> {
  const body = await readJsonBody<{ expectedLatest: string | null; projectFolder: string; fileCount: number; totalBytes: number }>(request);
  const projectId = params.projectId!;
  if (!['database', 'file-list'].every((piece) => state.savePieces.has(savePieceKey({ ...params, piece })))) {
    sendError(response, 409, 'FRONT_DOOR_SAVE_INCOMPLETE', `Save ${params.saveId} has missing pieces.`);
    return;
  }
  if ((latestSave(state, projectId)?.saveId ?? null) !== body.expectedLatest) {
    sendError(response, 409, 'FRONT_DOOR_SAVE_LATEST_CHANGED', 'Another save was recorded first.');
    return;
  }
  const recorded: SaveRecord = { saveId: params.saveId!, projectId, projectFolder: body.projectFolder, createdAt: new Date().toISOString(), fileCount: body.fileCount, totalBytes: body.totalBytes };
  state.saves.set(projectId, [...(state.saves.get(projectId) ?? []), recorded]);
  sendJson(response, 201, { recorded });
}

function temporaryKey(params: Record<string, string>): string {
  return `${params.projectId}/${decodePath(params.path!)}`;
}

function listTemporaryFiles(state: StorageState, projectId: string): { path: string; size: number; modifiedAt: string }[] {
  const prefix = `${projectId}/`;
  return [...state.temporaryFiles.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, file]) => ({ path: key.slice(prefix.length), size: file.bytes.length, modifiedAt: file.modifiedAt }));
}

async function getTemporaryFile({ state, request, response, params }: StorageCall): Promise<void> {
  const file = state.temporaryFiles.get(temporaryKey(params));
  if (!file) {
    sendError(response, 404, 'FRONT_DOOR_STORAGE_NOT_FOUND', `Temporary file ${decodePath(params.path!)} is not stored.`);
    return;
  }
  sendBytes(request, response, file.bytes, { 'Content-Type': 'application/octet-stream' });
}

function decodePath(value: string): string {
  return value.split('/').map((segment) => decodeURIComponent(segment)).join('/');
}
