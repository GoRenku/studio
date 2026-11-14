import { WorkerEntrypoint } from 'cloudflare:workers';
import { errorResponse } from '../http/error-response.js';
import { getSettingsArchive, listProjects, putSettingsArchive } from './account-files.js';
import { isSavePiece, type AccountScope } from './bucket-layout.js';
import { placeSampleFilm } from '../sample-library/place-sample-film.js';
import { getSavePiece, listSaves, putSavePiece, readLatestSave, recordSave } from './saves.js';
import { StorageApiError, invalidStorageRequest } from './storage-errors.js';
import { completeStoredFileUpload, createStoredFileUpload, getStoredFile, headStoredFile, putStoredFile, uploadStoredFilePart } from './stored-files.js';
import { deleteTemporaryFile, getTemporaryFile, listTemporaryFiles, putTemporaryFile } from './temporary-files.js';

/** The host name the sandbox uses; the account's Durable Object routes it here. */
export const STORAGE_API_HOST = 'storage.renku.internal';

interface StorageCall {
  env: Env;
  scope: AccountScope;
  request: Request;
  params: Record<string, string>;
}

type StorageRoute = { method: string; pattern: RegExp; handle: (call: StorageCall) => Promise<Response> };

const PROJECT = '/projects/(?<projectId>[^/]+)';
const STORED_FILE = `${PROJECT}/stored-files/(?<hash>[^/]+)`;
const SAVE = `${PROJECT}/saves/(?<saveId>[^/]+)`;

const json = async (value: unknown) => Response.json(value);

/** The internal storage API, one entry per endpoint; each calls one storage module function. */
const STORAGE_ROUTES: readonly StorageRoute[] = [
  { method: 'GET', pattern: /^\/projects$/, handle: ({ env, scope }) => listProjects(env, scope) },
  { method: 'HEAD', pattern: route(STORED_FILE), handle: ({ env, scope, params }) => headStoredFile(env, scope, params.projectId!, params.hash!) },
  { method: 'GET', pattern: route(STORED_FILE), handle: ({ env, scope, params, request }) => getStoredFile(env, scope, params.projectId!, params.hash!, request) },
  { method: 'PUT', pattern: route(STORED_FILE), handle: ({ env, scope, params, request }) => putStoredFile(env, scope, params.projectId!, params.hash!, request) },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads`), handle: ({ env, scope, params }) => createStoredFileUpload(env, scope, params.projectId!, params.hash!) },
  { method: 'PUT', pattern: route(`${STORED_FILE}/uploads/(?<uploadId>[^/]+)/parts/(?<part>[0-9]{1,5})`), handle: ({ env, scope, params, request }) => uploadStoredFilePart(env, scope, params.projectId!, params.hash!, params.uploadId!, Number(params.part), request) },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads/(?<uploadId>[^/]+)/complete`), handle: ({ env, scope, params, request }) => completeStoredFileUpload(env, scope, params.projectId!, params.hash!, params.uploadId!, request) },
  { method: 'GET', pattern: route(`${PROJECT}/saves`), handle: async ({ env, scope, params }) => json({ saves: await listSaves(env, scope, params.projectId!) }) },
  { method: 'GET', pattern: route(`${PROJECT}/saves/latest`), handle: async ({ env, scope, params }) => json({ latest: await readLatestSave(env, scope, params.projectId!) }) },
  { method: 'PUT', pattern: route(`${SAVE}/(?<piece>database|file-list)`), handle: ({ env, scope, params, request }) => putSavePiece(env, scope, params.projectId!, params.saveId!, savePiece(params.piece!), request) },
  { method: 'GET', pattern: route(`${SAVE}/(?<piece>database|file-list)`), handle: ({ env, scope, params }) => getSavePiece(env, scope, params.projectId!, params.saveId!, savePiece(params.piece!)) },
  { method: 'POST', pattern: route(`${SAVE}/record`), handle: ({ env, scope, params, request }) => recordSave(env, scope, params.projectId!, params.saveId!, request) },
  { method: 'GET', pattern: route(`${PROJECT}/temporary-files`), handle: ({ env, scope, params }) => listTemporaryFiles(env, scope, params.projectId!) },
  { method: 'PUT', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: ({ env, scope, params, request }) => putTemporaryFile(env, scope, params.projectId!, decodePath(params.path!), request) },
  { method: 'GET', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: ({ env, scope, params }) => getTemporaryFile(env, scope, params.projectId!, decodePath(params.path!)) },
  { method: 'DELETE', pattern: route(`${PROJECT}/temporary-files/(?<path>.+)`), handle: ({ env, scope, params }) => deleteTemporaryFile(env, scope, params.projectId!, decodePath(params.path!)) },
  { method: 'POST', pattern: /^\/sample-film\/placements$/, handle: ({ env, scope, request }) => placeSampleFilm(env, scope, request) },
  { method: 'PUT', pattern: /^\/settings$/, handle: ({ env, scope, request }) => putSettingsArchive(env, scope, request) },
  { method: 'GET', pattern: /^\/settings$/, handle: ({ env, scope }) => getSettingsArchive(env, scope) },
];

/**
 * Reached only from one account's sandbox through outbound interception; the
 * account comes from the Durable Object that registered it, never from the request.
 */
export class StorageApi extends WorkerEntrypoint<Env, AccountScope> {
  async fetch(request: Request): Promise<Response> {
    return await handleStorageRequest(this.env, { accountId: this.ctx.props.accountId }, request);
  }
}

export async function handleStorageRequest(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (url.hostname !== STORAGE_API_HOST) {
      throw invalidStorageRequest(`The storage API answers only ${STORAGE_API_HOST}.`);
    }
    for (const candidate of STORAGE_ROUTES) {
      const match = candidate.method === request.method ? candidate.pattern.exec(url.pathname) : null;
      if (match) {
        return await candidate.handle({ env, scope, request, params: { ...match.groups } });
      }
    }
    throw new StorageApiError(404, 'FRONT_DOOR_STORAGE_ENDPOINT_UNKNOWN', `No storage endpoint for ${request.method} ${url.pathname}.`);
  } catch (error) {
    if (error instanceof StorageApiError) {
      return errorResponse(error.status, error);
    }
    throw error;
  }
}

function route(pattern: string): RegExp {
  return new RegExp(`^${pattern}$`);
}

function savePiece(value: string) {
  if (!isSavePiece(value)) {
    throw invalidStorageRequest(`Unknown save piece: ${value}.`);
  }
  return value;
}

function decodePath(value: string): string {
  return value.split('/').map((segment) => decodeURIComponent(segment)).join('/');
}
