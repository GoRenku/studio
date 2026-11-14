import { isStructuredError } from '@gorenku/studio-diagnostics';
import { resolveAccount } from '../accounts/accounts.js';
import { verifyAgentToken } from '../accounts/agent-tokens.js';
import { errorResponse } from '../http/error-response.js';
import type { AccountScope } from '../storage/bucket-layout.js';
import { checkProjectUpload, recordUploadedProjectSave } from '../storage/project-uploads.js';
import { handleStorageRequest, STORAGE_API_HOST } from '../storage/storage-api.js';
import { StorageApiError } from '../storage/storage-errors.js';
import { agentSignInChallenge, mcpResource } from './oauth-metadata.js';

/** Where `renku cloud upload` sends a project from a person's computer. */
export const PROJECT_UPLOADS_PREFIX = '/cloud/project-uploads';

type UploadHandler = (env: Env, scope: AccountScope, request: Request, params: Record<string, string>) => Promise<Response>;

const PROJECT = '/projects/(?<projectId>[^/]+)';
const STORED_FILE = `${PROJECT}/stored-files/[^/]+`;

/**
 * The part of the storage API an upload needs, and nothing else: no reading
 * of saved files, no temporary files, no settings. Recording a save and the
 * up-front check go through the upload rules; the rest is the storage API itself.
 */
const UPLOAD_ROUTES: ReadonlyArray<{ method: string; pattern: RegExp; handle?: UploadHandler }> = [
  { method: 'GET', pattern: /^\/projects$/ },
  { method: 'POST', pattern: route(`${PROJECT}/upload-check`), handle: (env, scope, request, params) => checkProjectUpload(env, scope, params.projectId!, request) },
  { method: 'HEAD', pattern: route(STORED_FILE) },
  { method: 'PUT', pattern: route(STORED_FILE) },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads`) },
  { method: 'PUT', pattern: route(`${STORED_FILE}/uploads/[^/]+/parts/[0-9]{1,5}`) },
  { method: 'POST', pattern: route(`${STORED_FILE}/uploads/[^/]+/complete`) },
  { method: 'PUT', pattern: route(`${PROJECT}/saves/[^/]+/(database|file-list)`) },
  { method: 'POST', pattern: route(`${PROJECT}/saves/(?<saveId>[^/]+)/record`), handle: (env, scope, request, params) => recordUploadedProjectSave(env, scope, params.projectId!, params.saveId!, request) },
];

/** A signed-in person's project upload: the same sign-in as their AI app, into their own account only. */
export async function routeProjectUpload(request: Request, env: Env): Promise<Response> {
  let scope: AccountScope;
  try {
    const identity = await verifyAgentToken(env, request, mcpResource(request));
    scope = { accountId: (await resolveAccount(env, identity)).accountId };
  } catch (error) {
    if (!isStructuredError(error)) {
      throw error;
    }
    return error.code === 'FRONT_DOOR_NOT_INVITED' ? errorResponse(403, error) : agentSignInChallenge(request, error);
  }
  const url = new URL(request.url);
  const path = url.pathname.slice(PROJECT_UPLOADS_PREFIX.length);
  for (const candidate of UPLOAD_ROUTES) {
    const match = candidate.method === request.method ? candidate.pattern.exec(path) : null;
    if (!match) {
      continue;
    }
    if (!candidate.handle) {
      return await handleStorageRequest(env, scope, new Request(`http://${STORAGE_API_HOST}${path}${url.search}`, request));
    }
    try {
      return await candidate.handle(env, scope, request, { ...match.groups });
    } catch (error) {
      if (error instanceof StorageApiError) {
        return errorResponse(error.status, error);
      }
      throw error;
    }
  }
  return errorResponse(404, new StorageApiError(404, 'FRONT_DOOR_PROJECT_UPLOAD_ENDPOINT_UNKNOWN', `Project uploads have no endpoint for ${request.method} ${path}.`));
}

function route(pattern: string): RegExp {
  return new RegExp(`^${pattern}$`);
}
