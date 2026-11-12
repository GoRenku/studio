import { WorkerEntrypoint } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { requireHash, requireProjectId, storedFileKey, type AccountScope } from '../storage/bucket-layout.js';
import { holdStoredFile } from '../storage/stored-files.js';
import { createUploadLink, deletePendingUpload, fetchIntoUploads, listPendingUploads, readPendingUpload, sanitizeFileName, type UploadPlacement } from './agent-uploads.js';
import { linkUrl, signLink } from './link-tokens.js';

/** The host name the sandbox uses to ask for signed links and pending uploads; the account's Durable Object routes it here. */
export const LINKS_API_HOST = 'links.renku.internal';

/** A plain `type/subtype` content type, safe to put in a header. */
const CONTENT_TYPE = /^[a-z]+\/[a-z0-9][a-z0-9.+-]*$/;

interface LinksCall {
  env: Env;
  scope: AccountScope;
  request: Request;
  params: Record<string, string>;
}

type LinksRoute = { method: string; pattern: RegExp; handle: (call: LinksCall) => Promise<Response> };

/** Internal links API, one entry per endpoint. */
const LINKS_ROUTES: readonly LinksRoute[] = [
  { method: 'POST', pattern: /^\/media$/, handle: createMediaLink },
  { method: 'POST', pattern: /^\/downloads$/, handle: createDownloadLink },
  { method: 'POST', pattern: /^\/provider-inputs$/, handle: createProviderInputLink },
  { method: 'POST', pattern: /^\/uploads$/, handle: async ({ env, scope, request }) => Response.json(await createUploadLink(env, scope, await readUploadRequest(request))) },
  { method: 'POST', pattern: /^\/uploads\/from-url$/, handle: async ({ env, scope, request }) => Response.json({ upload: await fetchIntoUploads(env, scope, await readFetchRequest(request)) }) },
  { method: 'GET', pattern: /^\/uploads$/, handle: async ({ env, scope }) => Response.json({ uploads: await listPendingUploads(env, scope) }) },
  { method: 'GET', pattern: /^\/uploads\/(?<key>.+)$/, handle: ({ env, scope, params }) => readPendingUpload(env, scope, decodeKey(params.key!)) },
  { method: 'DELETE', pattern: /^\/uploads\/(?<key>.+)$/, handle: ({ env, scope, params }) => deletePendingUpload(env, scope, decodeKey(params.key!)) },
];

/**
 * Reached only from one account's sandbox through outbound interception; the
 * account comes from the Durable Object that registered it.
 */
export class LinksApi extends WorkerEntrypoint<Env, AccountScope> {
  async fetch(request: Request): Promise<Response> {
    return await handleLinksRequest(this.env, { accountId: this.ctx.props.accountId }, request);
  }
}

export async function handleLinksRequest(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const found = url.hostname === LINKS_API_HOST ? findRoute(request.method, url.pathname) : undefined;
  if (!found) {
    return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_LINKS_ENDPOINT_UNKNOWN', message: `No links endpoint for ${request.method} ${url.pathname}.` }));
  }
  try {
    return await found.route.handle({ env, scope, request, params: found.params });
  } catch (error) {
    if (error instanceof StructuredError) {
      return errorResponse(error.code === 'FRONT_DOOR_STORAGE_QUOTA_REACHED' ? 507 : 400, error);
    }
    throw error;
  }
}

function findRoute(method: string, pathname: string): { route: LinksRoute; params: Record<string, string> } | undefined {
  for (const route of LINKS_ROUTES) {
    const match = route.method === method ? route.pattern.exec(pathname) : null;
    if (match) {
      return { route, params: { ...match.groups } };
    }
  }
  return undefined;
}

/** A one-hour link a Codex panel can play a project video from. */
async function createMediaLink({ env, scope, request }: LinksCall): Promise<Response> {
  const body = (await request.json()) as { projectName?: unknown; path?: unknown };
  if (typeof body.projectName !== 'string' || typeof body.path !== 'string' || body.projectName.includes('/') || body.path.startsWith('/') || body.path.split('/').includes('..')) {
    throw invalidRequest('A media link needs { projectName, path } with a project-relative path.');
  }
  const { token, expiresAt } = await signLink(env, { kind: 'media', accountId: scope.accountId, projectName: body.projectName, path: body.path });
  return Response.json({ url: linkUrl(env, 'media', token), expiresAt });
}

/** A one-hour download link for a stored file the sandbox has already put in storage. */
async function createDownloadLink({ env, scope, request }: LinksCall): Promise<Response> {
  const body = (await request.json()) as { projectId?: unknown; hash?: unknown; fileName?: unknown };
  if (typeof body.projectId !== 'string' || typeof body.hash !== 'string' || typeof body.fileName !== 'string') {
    throw invalidRequest('A download link needs { projectId, hash, fileName }.');
  }
  const stored = await requireStoredFile(env, scope, body.projectId, body.hash);
  const { token, expiresAt } = await signLink(env, { kind: 'download', accountId: scope.accountId, ...stored, fileName: sanitizeFileName(body.fileName) });
  await holdStoredFile(env, scope, stored.projectId, stored.hash, expiresAt);
  return Response.json({ url: linkUrl(env, 'download', token), expiresAt });
}

/** A 24-hour link a provider fetches a stored file from, served with the content type in its grant. */
async function createProviderInputLink({ env, scope, request }: LinksCall): Promise<Response> {
  const body = (await request.json()) as { projectId?: unknown; hash?: unknown; fileName?: unknown; contentType?: unknown };
  if (typeof body.projectId !== 'string' || typeof body.hash !== 'string' || typeof body.fileName !== 'string' || typeof body.contentType !== 'string' || !CONTENT_TYPE.test(body.contentType)) {
    throw invalidRequest('A provider-input link needs { projectId, hash, fileName, contentType } with a type/subtype content type.');
  }
  const stored = await requireStoredFile(env, scope, body.projectId, body.hash);
  const { token, expiresAt } = await signLink(env, { kind: 'provider-input', accountId: scope.accountId, ...stored, fileName: sanitizeFileName(body.fileName), contentType: body.contentType });
  await holdStoredFile(env, scope, stored.projectId, stored.hash, expiresAt);
  return Response.json({ url: linkUrl(env, 'provider-input', token), expiresAt });
}

async function requireStoredFile(env: Env, scope: AccountScope, projectIdValue: string, hashValue: string): Promise<{ projectId: string; hash: string }> {
  const projectId = requireProjectId(projectIdValue);
  const hash = requireHash(hashValue);
  if (!(await env.RENKU_BUCKET.head(storedFileKey(scope, projectId, hash)))) {
    throw new StructuredError({ code: 'FRONT_DOOR_DOWNLOAD_NOT_STORED', message: 'Store the file before asking for its link.' });
  }
  return { projectId, hash };
}

async function readUploadRequest(request: Request): Promise<{ projectName: string; fileName: string; size: number } & UploadPlacement> {
  const body = (await request.json()) as { projectName?: unknown; fileName?: unknown; size?: unknown; folder?: unknown; unpack?: unknown };
  const placement = readUploadPlacement(body);
  if (typeof body.projectName !== 'string' || typeof body.fileName !== 'string' || !Number.isSafeInteger(body.size) || (body.size as number) <= 0 || !placement) {
    throw invalidRequest('An upload link needs { projectName, fileName, size, folder, unpack }.');
  }
  return { projectName: body.projectName, fileName: sanitizeFileName(body.fileName), size: body.size as number, ...placement };
}

async function readFetchRequest(request: Request): Promise<{ url: string; projectName: string; fileName?: string } & UploadPlacement> {
  const body = (await request.json()) as { url?: unknown; projectName?: unknown; fileName?: unknown; folder?: unknown; unpack?: unknown };
  const placement = readUploadPlacement(body);
  if (typeof body.url !== 'string' || typeof body.projectName !== 'string' || (body.fileName !== undefined && typeof body.fileName !== 'string') || !placement) {
    throw invalidRequest('Fetching into uploads needs { url, projectName, fileName?, folder, unpack }.');
  }
  return { url: body.url, projectName: body.projectName, fileName: body.fileName as string | undefined, ...placement };
}

/** The folder is a project-relative path the sandbox checks against its own rules; here it only has to be a plain relative path. */
function readUploadPlacement(body: { folder?: unknown; unpack?: unknown }): UploadPlacement | null {
  const { folder, unpack } = body;
  if (typeof folder !== 'string' || folder.length === 0 || folder.length > 512 || folder.startsWith('/') || folder.includes('\\') || folder.split('/').includes('..') || typeof unpack !== 'boolean') {
    return null;
  }
  return { folder, unpack };
}

function decodeKey(value: string): string {
  return value.split('/').map((segment) => decodeURIComponent(segment)).join('/');
}

function invalidRequest(message: string): StructuredError {
  return new StructuredError({ code: 'FRONT_DOOR_LINKS_REQUEST_INVALID', message });
}
