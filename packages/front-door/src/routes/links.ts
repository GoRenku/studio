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

/** GET /cloud/links/download/<token>: a stored project file, as a download. */
export async function serveDownloadLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'download');
  if (grant instanceof Response) {
    return grant;
  }
  const object = await env.RENKU_BUCKET.get(storedFileKey({ accountId: grant.accountId }, grant.projectId, grant.hash));
  if (!object) {
    return Response.json({ error: { code: 'FRONT_DOOR_DOWNLOAD_NOT_FOUND', message: 'This file is no longer in storage.' } }, { status: 404 });
  }
  return new Response(object.body, {
    headers: { 'Content-Length': String(object.size), 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${grant.fileName}"` },
  });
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
