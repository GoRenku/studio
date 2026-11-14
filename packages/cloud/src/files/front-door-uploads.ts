import { StructuredError } from '@gorenku/studio-diagnostics';
import type { UploadPlacement } from './pending-uploads.js';
import { FRONT_DOOR_UPLOAD_LIMIT_BYTES } from './pending-uploads.js';
import { sha256PassThrough, withKnownLength } from './sha256-stream.js';

/** What the front door needs of a Project object to bring bytes in. */
export interface UploadArrivals {
  startFetchedUpload(placement: UploadPlacement, size: number): Promise<{ uploadId: string; blobKey: string }>;
  recordUploadArrival(uploadId: string, arrival: { sha256: string; size: number }): Promise<void>;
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

/**
 * Fetches a public https address from the edge into a pending upload of the
 * Project: the address must say how large the file is, and be at most the
 * front-door limit, since the front door hashes the bytes as they pass.
 */
export async function fetchIntoUpload(input: { bucket: R2Bucket; project: UploadArrivals; url: string; placement: UploadPlacement }): Promise<void> {
  const source = new URL(input.url);
  if (source.protocol !== 'https:' || source.hostname === 'localhost' || source.hostname.endsWith('.internal')) {
    throw new StructuredError({ code: 'CLOUD_UPLOAD_URL_REFUSED', message: 'Only public https addresses can be fetched.' });
  }
  // Some file hosts refuse requests that do not name their client.
  const response = await fetch(source, { redirect: 'follow', headers: { 'User-Agent': 'Renku-Cloud/1.0 (+https://gorenku.com)' } });
  const size = Number(response.headers.get('Content-Length'));
  if (!response.ok || !response.body) {
    throw fetchFailed(`The address answered ${response.status}.`, 'Check that the link is public and has not expired.');
  }
  if (!Number.isSafeInteger(size) || size <= 0) {
    await response.body.cancel();
    throw fetchFailed('The address did not say how large the file is.', 'Download it to your computer and use renku_upload with fileName and size instead.');
  }
  if (size > FRONT_DOOR_UPLOAD_LIMIT_BYTES) {
    await response.body.cancel();
    throw fetchFailed(`The file is ${size} bytes, over the 95 MB an address can bring in.`, 'Download it to your computer and use renku_upload with fileName, size and sha256 instead.');
  }
  const { uploadId, blobKey } = await input.project.startFetchedUpload(input.placement, size);
  await input.project.recordUploadArrival(uploadId, await streamIntoBlob(input.bucket, blobKey, response.body, size));
}
