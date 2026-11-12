import { isStructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { storeLinkedUpload } from '../links/agent-uploads.js';
import { verifyLink, type LinkGrant } from '../links/link-tokens.js';
import { storedFileKey } from '../storage/bucket-layout.js';

/**
 * GET /cloud/links/media/<token>: a project video for a Codex panel. The
 * signed token names the account and file; the bytes stream from that
 * account's sandbox, with byte ranges for seeking. No browser cookie needed.
 */
export async function serveMediaLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'media');
  if (grant instanceof Response) {
    return grant;
  }
  const internal = new URL('http://sandbox/media-file');
  internal.search = new URLSearchParams({ project: grant.projectName, path: grant.path }).toString();
  const range = request.headers.get('Range');
  return await env.RENKU_SANDBOX.getByName(grant.accountId).forward('control', new Request(internal, { headers: range ? { Range: range } : {} }), 'only-if-awake');
}

/** GET /cloud/links/download/<token>: a stored project file, as a download, with byte ranges. */
export async function serveDownloadLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'download');
  if (grant instanceof Response) {
    return grant;
  }
  return await serveStoredFile(request, env, grant, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${grant.fileName}"` });
}

/** GET /cloud/links/provider-input/<token>: a stored project file for a provider to fetch, with its real content type and byte ranges. */
export async function serveProviderInputLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'provider-input');
  if (grant instanceof Response) {
    return grant;
  }
  return await serveStoredFile(request, env, grant, { 'Content-Type': grant.contentType, 'Content-Disposition': `inline; filename="${grant.fileName}"` });
}

/** The whole stored file, or the one byte range asked for: 206 with Content-Range, or 416 when the range is outside the file. */
async function serveStoredFile(request: Request, env: Env, grant: { accountId: string; projectId: string; hash: string }, headers: Record<string, string>): Promise<Response> {
  const key = storedFileKey({ accountId: grant.accountId }, grant.projectId, grant.hash);
  const stored = await env.RENKU_BUCKET.head(key);
  if (!stored) {
    return Response.json({ error: { code: 'FRONT_DOOR_DOWNLOAD_NOT_FOUND', message: 'This file is no longer in storage.' } }, { status: 404 });
  }
  const rangeHeader = request.headers.get('Range');
  const range = rangeHeader === null ? null : parseByteRange(rangeHeader, stored.size);
  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stored.size}`, 'Accept-Ranges': 'bytes' } });
  }
  const object = await env.RENKU_BUCKET.get(key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : {});
  if (!object) {
    return Response.json({ error: { code: 'FRONT_DOOR_DOWNLOAD_NOT_FOUND', message: 'This file is no longer in storage.' } }, { status: 404 });
  }
  const sent = { ...headers, 'Accept-Ranges': 'bytes' };
  if (!range) {
    return new Response(object.body, { headers: { ...sent, 'Content-Length': String(stored.size) } });
  }
  return new Response(object.body, {
    status: 206,
    headers: { ...sent, 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${stored.size}` },
  });
}

/**
 * One `bytes=` range: `start-end`, `start-` or the suffix `-length`. A header
 * this does not read, such as several ranges, is ignored and the whole file is sent.
 */
function parseByteRange(header: string, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) {
    return null;
  }
  if (match[1] === '') {
    const suffix = Number(match[2]);
    return suffix > 0 && size > 0 ? { start: Math.max(0, size - suffix), end: size - 1 } : 'unsatisfiable';
  }
  const start = Number(match[1]);
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  return start < size && start <= end ? { start, end } : 'unsatisfiable';
}

/** PUT /cloud/links/upload/<token>: a local file the agent sends with `curl -T`. */
export async function serveUploadLink(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'PUT') {
    return Response.json({ error: { code: 'FRONT_DOOR_UPLOAD_METHOD', message: 'Send the file with PUT, for example curl -T <file> "<link>".' } }, { status: 405 });
  }
  const grant = await readGrant(request, env, 'upload');
  if (grant instanceof Response) {
    return grant;
  }
  try {
    return await storeLinkedUpload(env, { accountId: grant.accountId }, grant, request);
  } catch (error) {
    if (isStructuredError(error)) {
      return errorResponse(error.code === 'FRONT_DOOR_STORAGE_QUOTA_REACHED' ? 507 : 400, error);
    }
    throw error;
  }
}

async function readGrant<K extends LinkGrant['kind']>(request: Request, env: Env, kind: K): Promise<Extract<LinkGrant, { kind: K }> | Response> {
  const token = new URL(request.url).pathname.slice(`/cloud/links/${kind}/`.length);
  try {
    return await verifyLink(env, token, kind);
  } catch (error) {
    if (isStructuredError(error)) {
      return errorResponse(403, error);
    }
    throw error;
  }
}
