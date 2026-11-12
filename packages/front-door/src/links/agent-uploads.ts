import { AwsClient } from 'aws4fetch';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { requireUploadRelativeKey, uploadKey, uploadPlacementKey, uploadPlacementsPrefix, uploadsPrefix, type AccountScope } from '../storage/bucket-layout.js';
import { listAllObjects } from '../storage/bucket-listing.js';
import { releaseStorage, reserveStorage } from '../storage/quota.js';
import { objectResponse } from '../storage/stored-files.js';
import { LINK_LIFETIME_MS, linkUrl, signLink } from './link-tokens.js';

/** Uploads up to this size go through the front door; larger ones go straight to R2 with a presigned link. */
export const FRONT_DOOR_UPLOAD_LIMIT_BYTES = 95 * 1024 ** 2;
export const AGENT_UPLOAD_LIMIT_BYTES = 5 * 1024 ** 3;

/** Where the sandbox puts an upload in its project: a project-relative folder, and whether to unpack a tar archive there. */
export interface UploadPlacement {
  folder: string;
  unpack: boolean;
}

export interface PendingUpload extends UploadPlacement {
  key: string;
  projectName: string;
  fileName: string;
  size: number;
}

/** A link the agent sends a local file to with `curl -T`. */
export async function createUploadLink(env: Env, scope: AccountScope, input: { projectName: string; fileName: string; size: number } & UploadPlacement): Promise<{ uploadUrl: string; expiresAt: string }> {
  if (input.size > AGENT_UPLOAD_LIMIT_BYTES) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_TOO_LARGE', message: 'Uploads are limited to 5 GB.' });
  }
  const uploadId = crypto.randomUUID();
  const key = uploadKey(scope, input.projectName, uploadId, input.fileName);
  await recordUploadPlacement(env, scope, input.projectName, uploadId, input);
  if (input.size <= FRONT_DOOR_UPLOAD_LIMIT_BYTES) {
    const { token, expiresAt } = await signLink(env, { kind: 'upload', accountId: scope.accountId, uploadId, fileName: input.fileName, size: input.size, projectName: input.projectName });
    return { uploadUrl: linkUrl(env, 'upload', token), expiresAt };
  }
  // The bytes bypass the Worker, so the room is reserved now.
  await reserveStorage(env, scope, input.size);
  return { uploadUrl: await presignR2Put(env, key), expiresAt: new Date(Date.now() + LINK_LIFETIME_MS).toISOString() };
}

/** Stores an upload that arrived through the front door's own link. */
export async function storeLinkedUpload(env: Env, scope: AccountScope, grant: { projectName: string; uploadId: string; fileName: string; size: number }, request: Request): Promise<Response> {
  const size = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size !== grant.size || !request.body) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_SIZE_MISMATCH', message: `This link expects exactly ${grant.size} bytes.`, suggestion: 'Ask your agent for a new upload link with the right size.' });
  }
  await reserveStorage(env, scope, size);
  await env.RENKU_BUCKET.put(uploadKey(scope, grant.projectName, grant.uploadId, grant.fileName), request.body);
  return Response.json({ uploaded: grant.fileName, size }, { status: 201 });
}

/** Fetches a public https URL from the edge (the sandbox has no Internet) into the account's pending uploads. */
export async function fetchIntoUploads(env: Env, scope: AccountScope, input: { url: string; projectName: string; fileName?: string } & UploadPlacement): Promise<PendingUpload> {
  const source = new URL(input.url);
  if (source.protocol !== 'https:' || source.hostname === 'localhost' || source.hostname.endsWith('.internal')) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_URL_REFUSED', message: 'Only public https addresses can be fetched.' });
  }
  // Some file hosts refuse requests that do not name their client.
  const response = await fetch(source, { redirect: 'follow', headers: { 'User-Agent': 'Renku-Cloud/1.0 (+https://gorenku.com)' } });
  const size = Number(response.headers.get('Content-Length'));
  if (!response.ok || !response.body) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_FETCH_FAILED', message: `The address answered ${response.status}.`, suggestion: 'Check that the link is public and has not expired.' });
  }
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_FETCH_FAILED', message: 'The address did not say how large the file is.', suggestion: 'Download it to your computer and use renku_upload with fileName and size instead.' });
  }
  if (size > AGENT_UPLOAD_LIMIT_BYTES) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_TOO_LARGE', message: 'Uploads are limited to 5 GB.' });
  }
  const fileName = sanitizeFileName(input.fileName ?? decodeURIComponent(source.pathname.split('/').pop() ?? '') ?? 'download');
  const uploadId = crypto.randomUUID();
  const placement = { folder: input.folder, unpack: input.unpack };
  await recordUploadPlacement(env, scope, input.projectName, uploadId, placement);
  await reserveStorage(env, scope, size);
  const body = response.body.pipeThrough(new FixedLengthStream(size));
  await env.RENKU_BUCKET.put(uploadKey(scope, input.projectName, uploadId, fileName), body);
  return { key: `${input.projectName}/${uploadId}/${fileName}`, projectName: input.projectName, fileName, size, ...placement };
}

/**
 * Uploads that have arrived, each with the placement recorded when its link
 * was made. An upload whose placement is gone is left for retention.
 */
export async function listPendingUploads(env: Env, scope: AccountScope): Promise<PendingUpload[]> {
  const prefix = uploadsPrefix(scope);
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix });
  if (objects.length === 0) {
    return [];
  }
  const placements = await readUploadPlacements(env, scope);
  return objects.flatMap((object) => {
    const key = object.key.slice(prefix.length);
    const [projectName, uploadId, fileName] = key.split('/');
    const placement = placements.get(`${projectName}/${uploadId}`);
    return placement ? [{ key, projectName: projectName!, fileName: fileName!, size: object.size, ...placement }] : [];
  });
}

async function recordUploadPlacement(env: Env, scope: AccountScope, projectName: string, uploadId: string, placement: UploadPlacement): Promise<void> {
  await env.RENKU_BUCKET.put(uploadPlacementKey(scope, projectName, uploadId), '', { customMetadata: { folder: placement.folder, unpack: String(placement.unpack) } });
}

/** Every recorded placement, by `<project>/<uploadId>`. */
async function readUploadPlacements(env: Env, scope: AccountScope): Promise<Map<string, UploadPlacement>> {
  const prefix = uploadPlacementsPrefix(scope);
  const { objects } = await listAllObjects(env.RENKU_BUCKET, { prefix, include: ['customMetadata'] });
  return new Map(objects.map((object) => [
    object.key.slice(prefix.length),
    { folder: object.customMetadata?.folder ?? '', unpack: object.customMetadata?.unpack === 'true' },
  ]));
}

export async function readPendingUpload(env: Env, scope: AccountScope, relativeKey: string): Promise<Response> {
  const object = await env.RENKU_BUCKET.get(`${uploadsPrefix(scope)}${requireUploadRelativeKey(relativeKey)}`);
  if (!object) {
    throw new StructuredError({ code: 'FRONT_DOOR_UPLOAD_NOT_FOUND', message: `No pending upload ${relativeKey}.` });
  }
  return objectResponse(object, false);
}

/** Removes an upload and its placement once the sandbox has pulled it into the project. */
export async function deletePendingUpload(env: Env, scope: AccountScope, relativeKey: string): Promise<Response> {
  const key = `${uploadsPrefix(scope)}${requireUploadRelativeKey(relativeKey)}`;
  const [projectName, uploadId] = relativeKey.split('/');
  const object = await env.RENKU_BUCKET.head(key);
  if (object) {
    await env.RENKU_BUCKET.delete(key);
    await releaseStorage(env, scope, object.size);
  }
  await env.RENKU_BUCKET.delete(uploadPlacementKey(scope, projectName!, uploadId!));
  return new Response(null, { status: 204 });
}

export function sanitizeFileName(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._ -]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 200);
  return cleaned || 'upload';
}

/** A one-hour presigned PUT straight to the R2 bucket, for files too large to pass through the Worker. */
export async function presignR2Put(env: Env, key: string): Promise<string> {
  const client = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' });
  const url = new URL(`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET_NAME}/${key.split('/').map(encodeURIComponent).join('/')}`);
  url.searchParams.set('X-Amz-Expires', String(LINK_LIFETIME_MS / 1000));
  const signed = await client.sign(new Request(url, { method: 'PUT' }), { aws: { signQuery: true } });
  return signed.url;
}

