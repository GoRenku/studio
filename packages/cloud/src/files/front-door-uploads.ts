import { StructuredError } from '@gorenku/studio-diagnostics';
import type { UploadPlacement } from './pending-uploads.js';
import { UPLOAD_LIMIT_BYTES } from './pending-uploads.js';
import { sha256PassThrough, withKnownLength } from './sha256-stream.js';

/** A fetched response of unknown length goes to R2 in parts of this size; R2 wants every part but the last the same size, and at least 5 MiB. */
export const FETCHED_UPLOAD_PART_BYTES = 16 * 1024 ** 2;

/** What the front door needs of a Project object to bring bytes in. */
export interface UploadArrivals {
  /** A new blob key for a fetched address's bytes, once its placement is checked. */
  fetchedUploadBlobKey(placement: UploadPlacement): Promise<string>;
  /** The fetched bytes are in their blob: the upload has arrived, to be placed with the others. */
  recordFetchedUpload(placement: UploadPlacement, blob: { blobKey: string; sha256: string; size: number }): Promise<void>;
}

/** Streams an upload's bytes into its blob, hashing them on the way; answers their SHA-256 and size. */
export async function streamIntoBlob(bucket: R2Bucket, blobKey: string, body: ReadableStream<Uint8Array>, size: number): Promise<{ sha256: string; size: number }> {
  const hashed = sha256PassThrough();
  await bucket.put(blobKey, withKnownLength(body.pipeThrough(hashed.stream), size));
  return hashed.result();
}

function fetchFailed(message: string, suggestion: string): StructuredError {
  return new StructuredError({ code: 'CLOUD_UPLOAD_FETCH_FAILED', message, suggestion });
}

function overLimit(size: number | 'more'): StructuredError {
  const amount = size === 'more' ? 'more than 5 GB' : `${size} bytes, over the 5 GB`;
  return fetchFailed(`The file is ${amount} one upload can be, so nothing was kept.`, 'Download it to your computer, split or shorten it there, and upload the parts.');
}

/** Collects streamed bytes into parts of one size, copying each chunk once. */
class UploadParts {
  #part = new Uint8Array(FETCHED_UPLOAD_PART_BYTES);
  #filled = 0;

  /** Adds a chunk; answers the parts it completed. */
  add(chunk: Uint8Array): Uint8Array[] {
    const completed: Uint8Array[] = [];
    let offset = 0;
    while (offset < chunk.byteLength) {
      const taken = Math.min(this.#part.byteLength - this.#filled, chunk.byteLength - offset);
      this.#part.set(chunk.subarray(offset, offset + taken), this.#filled);
      this.#filled += taken;
      offset += taken;
      if (this.#filled === this.#part.byteLength) completed.push(this.#take());
    }
    return completed;
  }

  /** The last, shorter part, if any bytes are left. */
  rest(): Uint8Array | null {
    return this.#filled > 0 ? this.#take() : null;
  }

  #take(): Uint8Array {
    const part = this.#part.subarray(0, this.#filled);
    this.#part = new Uint8Array(FETCHED_UPLOAD_PART_BYTES);
    this.#filled = 0;
    return part;
  }
}

/**
 * Streams bytes of unknown length into a blob with an R2 multipart upload,
 * hashing them on the way; answers their SHA-256 and size. Past `limitBytes`
 * the upload is aborted, so R2 keeps nothing of it.
 */
export async function streamIntoMultipartBlob(bucket: R2Bucket, blobKey: string, body: ReadableStream<Uint8Array>, limitBytes = UPLOAD_LIMIT_BYTES): Promise<{ sha256: string; size: number }> {
  const hashed = sha256PassThrough();
  const reader = body.pipeThrough(hashed.stream).getReader();
  const upload = await bucket.createMultipartUpload(blobKey);
  const parts = new UploadParts();
  const uploaded: R2UploadedPart[] = [];
  const send = async (part: Uint8Array) => void uploaded.push(await upload.uploadPart(uploaded.length + 1, part));
  let size = 0;
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      size += read.value.byteLength;
      if (size > limitBytes) throw overLimit('more');
      for (const part of parts.add(read.value)) await send(part);
    }
    const rest = parts.rest();
    if (rest || uploaded.length === 0) await send(rest ?? new Uint8Array());
    await upload.complete(uploaded);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    await upload.abort();
    throw error;
  }
  return hashed.result();
}

/** The response's length when its bytes arrive as it says: none for a compressed body, which fetch decodes. */
function declaredLength(response: Response): number | null {
  const encoding = response.headers.get('Content-Encoding');
  const length = response.headers.get('Content-Length');
  if (length === null || (encoding !== null && encoding !== 'identity')) return null;
  const size = Number(length);
  return Number.isSafeInteger(size) && size >= 0 ? size : null;
}

/**
 * Fetches a public https address from the edge into a new blob of the
 * Project, hashing the bytes as they pass, then records it as an arrived
 * upload. A response that says its length goes to R2 in one upload, up to
 * the 5 GB one upload can be; one that does not goes in parts, and is
 * refused once it passes that size.
 */
export async function fetchIntoUpload(input: { bucket: R2Bucket; project: UploadArrivals; url: string; placement: UploadPlacement }): Promise<void> {
  const source = new URL(input.url);
  if (source.protocol !== 'https:' || source.hostname === 'localhost' || source.hostname.endsWith('.internal')) {
    throw new StructuredError({ code: 'CLOUD_UPLOAD_URL_REFUSED', message: 'Only public https addresses can be fetched.' });
  }
  // Some file hosts refuse requests that do not name their client.
  const response = await fetch(source, { redirect: 'follow', headers: { 'User-Agent': 'Renku-Cloud/1.0 (+https://gorenku.com)' } });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw fetchFailed(`The address answered ${response.status}.`, 'Check that the link is public and has not expired.');
  }
  const size = declaredLength(response);
  if (size !== null && size > UPLOAD_LIMIT_BYTES) {
    await response.body.cancel();
    throw overLimit(size);
  }
  const blobKey = await input.project.fetchedUploadBlobKey(input.placement);
  const arrival = size === null
    ? await streamIntoMultipartBlob(input.bucket, blobKey, response.body)
    : await streamIntoBlob(input.bucket, blobKey, response.body, size);
  try {
    await input.project.recordFetchedUpload(input.placement, { blobKey, ...arrival });
  } catch (error) {
    // No upload names the blob, so nothing else would delete it.
    await input.bucket.delete(blobKey);
    throw error;
  }
}
