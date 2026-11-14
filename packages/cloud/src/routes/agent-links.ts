import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { parseByteRange } from '../files/byte-range.js';
import { storedObjectMissing } from '../files/file-store-errors.js';
import { folderArchiveSize, folderArchiveStream, type FolderArchiveMember } from '../files/folder-archive.js';
import { streamIntoBlob } from '../files/front-door-uploads.js';
import { withKnownLength } from '../files/sha256-stream.js';
import { errorResponse } from '../http/error-response.js';
import { verifyLink, type LinkGrant, type LinkedBlob } from '../links/link-tokens.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { transferBlobMismatch } from '../transfers/transfer-errors.js';

const LINK_PREFIX = '/cloud/links/';

async function readGrant<K extends LinkGrant['kind']>(request: Request, env: Env, kind: K): Promise<Extract<LinkGrant, { kind: K }> | Response> {
  const token = new URL(request.url).pathname.slice(`${LINK_PREFIX}${kind}/`.length);
  try {
    return await verifyLink(env, token, kind);
  } catch (error) {
    if (isStructuredError(error)) return errorResponse(403, error);
    throw error;
  }
}

function contentDisposition(disposition: 'attachment' | 'inline', fileName: string): string {
  return `${disposition}; filename="${fileName.replace(/["\\\r\n]/g, '-')}"`;
}

/** One stored blob, whole or the one byte range asked for: 206 with Content-Range, or 416 when the range is outside it. */
async function serveBlob(request: Request, env: Env, blob: LinkedBlob, headers: Record<string, string>): Promise<Response> {
  const sent = new Headers({ ...headers, 'Accept-Ranges': 'bytes', ETag: `"${blob.sha256}"`, 'Cache-Control': 'private, max-age=3600' });
  const range = parseByteRange(request.method === 'GET' ? request.headers.get('Range') : null, blob.size);
  if (range === 'unsatisfiable') {
    sent.set('Content-Range', `bytes */${blob.size}`);
    return new Response(null, { status: 416, headers: sent });
  }
  const length = range ? range.end - range.start + 1 : blob.size;
  sent.set('Content-Length', String(length));
  if (range) sent.set('Content-Range', `bytes ${range.start}-${range.end}/${blob.size}`);
  const status = range ? 206 : 200;
  if (request.method === 'HEAD') return new Response(null, { status, headers: sent });
  const stored = await env.RENKU_BUCKET.get(blob.blobKey, range ? { range: { offset: range.start, length } } : {});
  if (!stored) throw storedObjectMissing(blob.blobKey);
  return new Response(stored.body, { status, headers: sent });
}

/** GET /cloud/links/download/<token>: a Project file as a download, streamed from R2 by its blob key, with byte ranges. */
async function serveDownloadLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'download');
  if (grant instanceof Response) return grant;
  return await serveBlob(request, env, grant, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': contentDisposition('attachment', grant.fileName) });
}

/** GET /cloud/links/provider-input/<token>: a Project file for a provider to fetch, with its real content type and byte ranges. */
async function serveProviderInputLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'provider-input');
  if (grant instanceof Response) return grant;
  return await serveBlob(request, env, grant, { 'Content-Type': grant.contentType, 'Content-Disposition': contentDisposition('inline', grant.fileName) });
}

/** GET /cloud/links/media/<token>: a Project file a Codex panel shows, with its real content type and byte ranges for seeking. */
async function serveMediaLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'media');
  if (grant instanceof Response) return grant;
  return await serveBlob(request, env, grant, { 'Content-Type': grant.contentType, 'Content-Disposition': contentDisposition('inline', grant.fileName) });
}

/** GET /cloud/links/folder/<token>: a folder as one `.tar`, built here from the Project's file index and its blobs. */
async function serveFolderLink(request: Request, env: Env): Promise<Response> {
  const grant = await readGrant(request, env, 'folder');
  if (grant instanceof Response) return grant;
  const project = projectObjectOf(env, { accountId: grant.accountId, projectId: grant.projectId });
  const members = await unwrapRpc(project.folderArchiveMembers(grant.folder)) as FolderArchiveMember[];
  const size = folderArchiveSize(members);
  const headers = {
    'Content-Type': 'application/x-tar',
    'Content-Disposition': contentDisposition('attachment', grant.archiveName),
    'Content-Length': String(size),
    'Cache-Control': 'no-store',
  };
  return new Response(request.method === 'HEAD' ? null : withKnownLength(folderArchiveStream(env.RENKU_BUCKET, members), size), { headers });
}

/** PUT /cloud/links/upload/<token>: a file the agent sends with `curl -T`, hashed while it streams into its blob. */
async function serveUploadLink(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'PUT') {
    return errorResponse(405, new StructuredError({ code: 'CLOUD_UPLOAD_METHOD', message: 'Send the file with PUT, for example curl -T <file> "<link>".' }));
  }
  const grant = await readGrant(request, env, 'upload');
  if (grant instanceof Response) return grant;
  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size !== grant.size || !request.body) {
    return errorResponse(400, new StructuredError({
      code: 'CLOUD_UPLOAD_SIZE_MISMATCH',
      message: `This link expects exactly ${grant.size} bytes.`,
      suggestion: 'Ask renku_upload for a new link with the file\'s exact size.',
    }));
  }
  const project = projectObjectOf(env, { accountId: grant.accountId, projectId: grant.projectId });
  let blobKey: string;
  try {
    blobKey = await unwrapRpc(project.frontDoorUploadKey(grant.uploadId, size));
  } catch (error) {
    if (isStructuredError(error)) return errorResponse(error.code === 'CLOUD_UPLOAD_NOT_FOUND' ? 410 : 400, error);
    throw error;
  }
  const arrival = await streamIntoBlob(env.RENKU_BUCKET, blobKey, request.body, size);
  try {
    await unwrapRpc(project.recordUploadArrival(grant.uploadId, arrival));
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    // The pending upload is gone, as after the Project was rewound: nothing will place these bytes.
    if (error.code === 'CLOUD_UPLOAD_NOT_FOUND') await env.RENKU_BUCKET.delete(blobKey);
    return errorResponse(error.code === 'CLOUD_UPLOAD_NOT_FOUND' ? 410 : 400, error);
  }
  return Response.json({ uploaded: grant.fileName, size }, { status: 201 });
}

/**
 * PUT /cloud/links/transfer-blob/<token>: one file content of a Project that
 * renku cloud upload sends, hashed while it streams into its blob; bytes that
 * are not the SHA-256 the link was made for are deleted and refused.
 */
async function serveTransferBlobLink(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'PUT') {
    return errorResponse(405, new StructuredError({ code: 'CLOUD_UPLOAD_METHOD', message: 'Send the file content with PUT.' }));
  }
  const grant = await readGrant(request, env, 'transfer-blob');
  if (grant instanceof Response) return grant;
  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size !== grant.size || !request.body) {
    return errorResponse(400, transferBlobMismatch(grant, { sha256: 'unknown', size: Number.isSafeInteger(size) ? size : -1 }));
  }
  const arrival = await streamIntoBlob(env.RENKU_BUCKET, grant.blobKey, request.body, size);
  if (arrival.sha256 !== grant.sha256 || arrival.size !== grant.size) {
    await env.RENKU_BUCKET.delete(grant.blobKey);
    return errorResponse(400, transferBlobMismatch(grant, arrival));
  }
  return Response.json({ sha256: arrival.sha256, size: arrival.size }, { status: 201 });
}

const LINK_ROUTES: Readonly<Record<string, (request: Request, env: Env) => Promise<Response>>> = {
  download: serveDownloadLink,
  'provider-input': serveProviderInputLink,
  media: serveMediaLink,
  folder: serveFolderLink,
  upload: serveUploadLink,
  'transfer-blob': serveTransferBlobLink,
};

/** `/cloud/links/<kind>/<token>`: signed links, which need no browser session; the token names the account and what it grants. */
export async function routeLinkRequest(request: Request, env: Env): Promise<Response> {
  const kind = new URL(request.url).pathname.slice(LINK_PREFIX.length).split('/')[0] ?? '';
  const route = Object.hasOwn(LINK_ROUTES, kind) ? LINK_ROUTES[kind] : undefined;
  return route ? await route(request, env) : errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_NOT_FOUND', message: 'Not found.' }));
}
