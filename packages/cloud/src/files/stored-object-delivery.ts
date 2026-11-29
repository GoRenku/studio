import { STORED_OBJECT_RESPONSE_HEADER, type StoredObjectResponseDescription } from '@gorenku/studio/server-stored-object';
import { parseByteRange } from './byte-range.js';
import { storedObjectHeaderInvalid, storedObjectMissing } from './file-store-errors.js';

/** Stored objects never change, so a browser may keep one as long as it likes. */
const STORED_OBJECT_CACHE_CONTROL = 'private, max-age=31536000, immutable';
const SHA256_HEX = /^[a-f0-9]{64}$/;

function readDescription(header: string): StoredObjectResponseDescription {
  let value: unknown;
  try {
    value = JSON.parse(header);
  } catch {
    throw storedObjectHeaderInvalid();
  }
  const description = value as Partial<StoredObjectResponseDescription> | null;
  if (
    typeof description?.key !== 'string' || description.key === ''
    || typeof description.sha256 !== 'string' || !SHA256_HEX.test(description.sha256)
    || typeof description.size !== 'number' || !Number.isSafeInteger(description.size) || description.size < 0
    || typeof description.contentType !== 'string' || description.contentType === ''
  ) {
    throw storedObjectHeaderInvalid();
  }
  return description as StoredObjectResponseDescription;
}

/** Whether an If-None-Match header names this entity tag (weak comparison, as RFC 9110 asks for it). */
function matchesEntityTag(header: string | null, entityTag: string): boolean {
  if (header === null) return false;
  return header.split(',').map((tag) => tag.trim().replace(/^W\//, '')).some((tag) => tag === '*' || tag === entityTag);
}

/** The Range header to honor: none when If-Range names another version of the file. */
function honoredRangeHeader(request: Request, entityTag: string): string | null {
  if (request.method !== 'GET') return null;
  const ifRange = request.headers.get('If-Range');
  return ifRange === null || ifRange === entityTag ? request.headers.get('Range') : null;
}

/**
 * The front door's answer to a response from one of its own Durable Objects.
 * A response that names a stored object (Studio's `Renku-Stored-Object`
 * header) has no body; the front door removes the header and streams the
 * object from R2: `304` when the browser already holds it, one byte range
 * (`206`) when asked, the whole object otherwise. Its SHA-256 is the ETag.
 * Every other response passes through unchanged.
 */
export async function deliverStoredObject(bucket: R2Bucket, request: Request, response: Response): Promise<Response> {
  const header = response.headers.get(STORED_OBJECT_RESPONSE_HEADER);
  if (header === null) return response;
  const description = readDescription(header);
  const entityTag = `"${description.sha256}"`;
  const headers = new Headers(response.headers);
  headers.delete(STORED_OBJECT_RESPONSE_HEADER);
  headers.delete('Content-Length');
  headers.set('ETag', entityTag);
  headers.set('Accept-Ranges', 'bytes');
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', STORED_OBJECT_CACHE_CONTROL);
  if (matchesEntityTag(request.headers.get('If-None-Match'), entityTag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set('Content-Type', description.contentType);
  const range = parseByteRange(honoredRangeHeader(request, entityTag), description.size);
  if (range === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${description.size}`);
    return new Response(null, { status: 416, headers });
  }
  const length = range ? range.end - range.start + 1 : description.size;
  headers.set('Content-Length', String(length));
  if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${description.size}`);
  const status = range ? 206 : 200;
  if (request.method === 'HEAD') return new Response(null, { status, headers });
  const stored = await bucket.get(description.key, range ? { range: { offset: range.start, length } } : {});
  if (!stored) throw storedObjectMissing(description.key);
  return new Response(stored.body, { status, headers });
}
