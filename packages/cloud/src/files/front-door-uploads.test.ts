import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { FETCHED_UPLOAD_PART_BYTES, streamIntoMultipartBlob } from './front-door-uploads.js';

function streamOf(bytes: Uint8Array, chunk = 1024 ** 2): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + chunk));
      offset += chunk;
    },
  });
}

describe('fetched bytes of unknown length', () => {
  it('go to R2 in equal parts with a shorter last one, hashed on the way', async () => {
    const bucket = new MemoryBucket();
    const bytes = new Uint8Array(2 * FETCHED_UPLOAD_PART_BYTES + 5).map((_, index) => index % 253);
    const arrival = await streamIntoMultipartBlob(bucket as unknown as R2Bucket, 'blobs/streamed', streamOf(bytes, 3 * 1024 ** 2 + 1));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    expect(arrival).toEqual({ sha256, size: bytes.length });
    // Compared by hash: a deep comparison of 32 MB is too slow.
    expect(createHash('sha256').update(bucket.objects.get('blobs/streamed')!.bytes).digest('hex')).toBe(sha256);
    expect(bucket.multipartUploadsStarted).toBe(1);
    expect(bucket.uploads.size).toBe(0);
  });

  it('keep an empty body as an empty blob', async () => {
    const bucket = new MemoryBucket();
    expect(await streamIntoMultipartBlob(bucket as unknown as R2Bucket, 'blobs/empty', streamOf(new Uint8Array()))).toEqual({ sha256: createHash('sha256').digest('hex'), size: 0 });
    expect(bucket.objects.get('blobs/empty')!.bytes).toEqual(new Uint8Array());
  });

  it('are refused past the limit, and the multipart upload is aborted so R2 keeps nothing', async () => {
    const bucket = new MemoryBucket();
    const bytes = new Uint8Array(FETCHED_UPLOAD_PART_BYTES + 10);
    await expect(streamIntoMultipartBlob(bucket as unknown as R2Bucket, 'blobs/too-big', streamOf(bytes), FETCHED_UPLOAD_PART_BYTES + 9))
      .rejects.toMatchObject({ code: 'CLOUD_UPLOAD_FETCH_FAILED', message: expect.stringContaining('more than 5 GB') });
    expect(bucket.uploads.size).toBe(0);
    expect(bucket.objects.has('blobs/too-big')).toBe(false);
  });
});
