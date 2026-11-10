import { WorkerEntrypoint } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { requireHash, requireProjectId, storedFileKey, type AccountScope } from '../storage/bucket-layout.js';
import { createUploadLink, deletePendingUpload, fetchIntoUploads, listPendingUploads, readPendingUpload, sanitizeFileName } from './agent-uploads.js';
import { linkUrl, signLink } from './link-tokens.js';

/** The host name the sandbox uses to ask for signed links and pending uploads; the account's Durable Object routes it here. */
export const LINKS_API_HOST = 'links.renku.internal';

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
  const projectId = requireProjectId(body.projectId);
  const hash = requireHash(body.hash);
  if (!(await env.RENKU_BUCKET.head(storedFileKey(scope, projectId, hash)))) {
    throw new StructuredError({ code: 'FRONT_DOOR_DOWNLOAD_NOT_STORED', message: 'Store the file before asking for its download link.' });
  }
  const { token, expiresAt } = await signLink(env, { kind: 'download', accountId: scope.accountId, projectId, hash, fileName: sanitizeFileName(body.fileName) });
  return Response.json({ url: linkUrl(env, 'download', token), expiresAt });
}

async function readUploadRequest(request: Request): Promise<{ projectName: string; fileName: string; size: number }> {
  const body = (await request.json()) as { projectName?: unknown; fileName?: unknown; size?: unknown };
  if (typeof body.projectName !== 'string' || typeof body.fileName !== 'string' || !Number.isSafeInteger(body.size) || (body.size as number) <= 0) {
    throw invalidRequest('An upload link needs { projectName, fileName, size }.');
  }
  return { projectName: body.projectName, fileName: sanitizeFileName(body.fileName), size: body.size as number };
}

async function readFetchRequest(request: Request): Promise<{ url: string; projectName: string; fileName?: string }> {
  const body = (await request.json()) as { url?: unknown; projectName?: unknown; fileName?: unknown };
  if (typeof body.url !== 'string' || typeof body.projectName !== 'string' || (body.fileName !== undefined && typeof body.fileName !== 'string')) {
    throw invalidRequest('Fetching into uploads needs { url, projectName, fileName? }.');
  }
  return { url: body.url, projectName: body.projectName, fileName: body.fileName as string | undefined };
}

function decodeKey(value: string): string {
  return value.split('/').map((segment) => decodeURIComponent(segment)).join('/');
}

function invalidRequest(message: string): StructuredError {
  return new StructuredError({ code: 'FRONT_DOOR_LINKS_REQUEST_INVALID', message });
}
