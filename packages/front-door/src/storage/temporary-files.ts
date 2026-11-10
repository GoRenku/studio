import { temporaryFileKey, temporaryFilesPrefix, type AccountScope } from './bucket-layout.js';
import { listAllObjects } from './bucket-listing.js';
import { releaseStorage, requireContentLength, reserveStorage } from './quota.js';
import { storageObjectMissing } from './storage-errors.js';
import { objectResponse } from './stored-files.js';

/** The mirror of a project's tmp/ folder: kept as plain files, replaced when they change. */
export async function putTemporaryFile(env: Env, scope: AccountScope, projectId: string, relativePath: string, request: Request): Promise<Response> {
  const key = temporaryFileKey(scope, projectId, relativePath);
  const size = requireContentLength(request);
  const previous = await env.RENKU_BUCKET.head(key);
  await reserveStorage(env, scope, size);
  await env.RENKU_BUCKET.put(key, request.body, { customMetadata: { modifiedAt: request.headers.get('X-Renku-Modified-At') ?? new Date().toISOString() } });
  await releaseStorage(env, scope, previous?.size ?? 0);
  return Response.json({ stored: relativePath }, { status: 201 });
}

export async function getTemporaryFile(env: Env, scope: AccountScope, projectId: string, relativePath: string): Promise<Response> {
  const object = await env.RENKU_BUCKET.get(temporaryFileKey(scope, projectId, relativePath));
  if (!object) {
    throw storageObjectMissing(`Temporary file ${relativePath}`);
  }
  return objectResponse(object, false);
}

export async function deleteTemporaryFile(env: Env, scope: AccountScope, projectId: string, relativePath: string): Promise<Response> {
  const key = temporaryFileKey(scope, projectId, relativePath);
  const previous = await env.RENKU_BUCKET.head(key);
  if (previous) {
    await env.RENKU_BUCKET.delete(key);
    await releaseStorage(env, scope, previous.size);
  }
  return new Response(null, { status: 204 });
}

export async function listTemporaryFiles(env: Env, scope: AccountScope, projectId: string): Promise<Response> {
  const prefix = temporaryFilesPrefix(scope, projectId);
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix, include: ['customMetadata'] });
  return Response.json({
    files: objects.map((object) => ({ path: object.key.slice(prefix.length), size: object.size, modifiedAt: object.customMetadata?.modifiedAt ?? object.uploaded.toISOString() })),
  });
}
