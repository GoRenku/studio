import { storedFileHoldKey, storedFileKey, type AccountScope } from './bucket-layout.js';
import { releaseStorage, requireContentLength, reserveStorage } from './quota.js';
import { StorageApiError, storageObjectMissing } from './storage-errors.js';

/** Files over this size go up in parts. */
export const MULTIPART_THRESHOLD_BYTES = 64 * 1024 ** 2;

/** Stored files are named by their SHA-256 and written once: an existing hash is never replaced. */
export async function headStoredFile(env: Env, scope: AccountScope, projectId: string, hash: string): Promise<Response> {
  const object = await env.RENKU_BUCKET.head(storedFileKey(scope, projectId, hash));
  return object ? new Response(null, { status: 200, headers: { 'Content-Length': String(object.size) } }) : new Response(null, { status: 404 });
}

export async function getStoredFile(env: Env, scope: AccountScope, projectId: string, hash: string, request: Request): Promise<Response> {
  const object = await env.RENKU_BUCKET.get(storedFileKey(scope, projectId, hash), { range: request.headers });
  if (!object) {
    throw storageObjectMissing(`Stored file ${hash}`);
  }
  return objectResponse(object, request.headers.has('Range'));
}

export async function putStoredFile(env: Env, scope: AccountScope, projectId: string, hash: string, request: Request): Promise<Response> {
  const key = storedFileKey(scope, projectId, hash);
  const size = requireContentLength(request);
  if (size > MULTIPART_THRESHOLD_BYTES) {
    throw new StorageApiError(413, 'FRONT_DOOR_STORAGE_USE_MULTIPART', `Stored files over ${MULTIPART_THRESHOLD_BYTES} bytes must be uploaded in parts.`);
  }
  if (await env.RENKU_BUCKET.head(key)) {
    return Response.json({ stored: 'existing' });
  }
  await reserveStorage(env, scope, size);
  let written: R2Object | null;
  try {
    // R2 checks the SHA-256 itself and refuses the write on a mismatch.
    written = await env.RENKU_BUCKET.put(key, request.body, { onlyIf: { etagDoesNotMatch: '*' }, sha256: hash });
  } catch (error) {
    await releaseStorage(env, scope, size);
    throw new StorageApiError(422, 'FRONT_DOOR_STORAGE_PUT_REFUSED', `Storage refused stored file ${hash}: ${error instanceof Error ? error.message : String(error)}`, 'Check that the file content matches its SHA-256 name.');
  }
  if (!written) {
    await releaseStorage(env, scope, size);
    return Response.json({ stored: 'existing' });
  }
  return Response.json({ stored: 'new' }, { status: 201 });
}

export async function createStoredFileUpload(env: Env, scope: AccountScope, projectId: string, hash: string): Promise<Response> {
  const key = storedFileKey(scope, projectId, hash);
  if (await env.RENKU_BUCKET.head(key)) {
    return Response.json({ stored: 'existing' });
  }
  const upload = await env.RENKU_BUCKET.createMultipartUpload(key);
  return Response.json({ uploadId: upload.uploadId }, { status: 201 });
}

export async function uploadStoredFilePart(env: Env, scope: AccountScope, projectId: string, hash: string, uploadId: string, partNumber: number, request: Request): Promise<Response> {
  const size = requireContentLength(request);
  await reserveStorage(env, scope, size);
  const upload = env.RENKU_BUCKET.resumeMultipartUpload(storedFileKey(scope, projectId, hash), uploadId);
  try {
    const part = await upload.uploadPart(partNumber, request.body!);
    return Response.json({ partNumber: part.partNumber, etag: part.etag });
  } catch (error) {
    await releaseStorage(env, scope, size);
    throw error;
  }
}

export async function completeStoredFileUpload(env: Env, scope: AccountScope, projectId: string, hash: string, uploadId: string, request: Request): Promise<Response> {
  const body = (await request.json()) as { parts?: R2UploadedPart[] };
  if (!Array.isArray(body.parts) || body.parts.length === 0) {
    throw new StorageApiError(400, 'FRONT_DOOR_STORAGE_REQUEST_INVALID', 'Completing an upload needs its list of parts.');
  }
  const upload = env.RENKU_BUCKET.resumeMultipartUpload(storedFileKey(scope, projectId, hash), uploadId);
  await upload.complete(body.parts);
  return Response.json({ stored: 'new' }, { status: 201 });
}

/**
 * Keeps a stored file through retention until `until`, the expiry of a link
 * to it: a file no save lists would otherwise go 24 hours after it was first
 * stored, whenever its link was made. The latest link's expiry wins.
 */
export async function holdStoredFile(env: Env, scope: AccountScope, projectId: string, hash: string, until: string): Promise<void> {
  const key = storedFileHoldKey(scope, projectId, hash);
  const held = Date.parse((await env.RENKU_BUCKET.head(key))?.customMetadata?.heldUntil ?? '');
  if (!(held >= Date.parse(until))) {
    await env.RENKU_BUCKET.put(key, '', { customMetadata: { heldUntil: until } });
  }
}

/** Body plus the headers a ranged or full read needs. */
export function objectResponse(object: R2ObjectBody, ranged: boolean): Response {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  const range = object.range as { offset?: number; length?: number } | undefined;
  if (ranged && range && typeof range.offset === 'number') {
    const length = range.length ?? object.size - range.offset;
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { status: 200, headers });
}
