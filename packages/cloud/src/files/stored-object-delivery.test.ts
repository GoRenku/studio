import { createHash } from 'node:crypto';
import { STORED_OBJECT_RESPONSE_HEADER } from '@gorenku/studio/server-stored-object';
import { describe, expect, it } from 'vitest';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { deliverStoredObject } from './stored-object-delivery.js';

const BYTES = '0123456789';
const SHA256 = createHash('sha256').update(BYTES).digest('hex');
const KEY = 'accounts/acct-a/projects/p1/blobs/b1';

async function bucketWithObject() {
  const bucket = new MemoryBucket();
  await bucket.put(KEY, BYTES);
  return bucket as unknown as R2Bucket & MemoryBucket;
}

function studioAnswer(headers: Record<string, string> = {}): Response {
  return new Response(null, {
    headers: { ...headers, [STORED_OBJECT_RESPONSE_HEADER]: JSON.stringify({ key: KEY, sha256: SHA256, size: 10, contentType: 'video/mp4' }) },
  });
}

function browserRequest(headers: Record<string, string> = {}, method = 'GET'): Request {
  return new Request('https://renku.example/studio-api/projects/nave/asset-files/a1/file', { method, headers });
}

describe('stored-object delivery', () => {
  it('streams the object with its SHA-256 as ETag and drops the internal header', async () => {
    const response = await deliverStoredObject(await bucketWithObject(), browserRequest(), studioAnswer({ 'Content-Disposition': 'inline' }));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(BYTES);
    expect(response.headers.get(STORED_OBJECT_RESPONSE_HEADER)).toBeNull();
    expect(Object.fromEntries(response.headers)).toMatchObject({
      etag: `"${SHA256}"`,
      'content-type': 'video/mp4',
      'content-length': '10',
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=31536000, immutable',
      'content-disposition': 'inline',
    });
  });

  it('keeps the cache rule Studio chose', async () => {
    const response = await deliverStoredObject(await bucketWithObject(), browserRequest(), studioAnswer({ 'Cache-Control': 'no-store' }));
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 304 without reading the bucket when the browser holds this version', async () => {
    const bucket = await bucketWithObject();
    bucket.objects.clear();
    const response = await deliverStoredObject(bucket, browserRequest({ 'If-None-Match': `W/"other", "${SHA256}"` }), studioAnswer());
    expect(response.status).toBe(304);
    expect(response.headers.get('ETag')).toBe(`"${SHA256}"`);
    expect(await response.text()).toBe('');
  });

  it('serves one byte range, and the whole object when If-Range names another version', async () => {
    const bucket = await bucketWithObject();
    const partial = await deliverStoredObject(bucket, browserRequest({ Range: 'bytes=2-5' }), studioAnswer());
    expect(partial.status).toBe(206);
    expect(partial.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(partial.headers.get('Content-Length')).toBe('4');
    expect(await partial.text()).toBe('2345');
    const suffix = await deliverStoredObject(bucket, browserRequest({ Range: 'bytes=-3', 'If-Range': `"${SHA256}"` }), studioAnswer());
    expect(await suffix.text()).toBe('789');
    const whole = await deliverStoredObject(bucket, browserRequest({ Range: 'bytes=2-5', 'If-Range': '"older"' }), studioAnswer());
    expect(whole.status).toBe(200);
    expect(await whole.text()).toBe(BYTES);
  });

  it('refuses a range outside the object', async () => {
    const response = await deliverStoredObject(await bucketWithObject(), browserRequest({ Range: 'bytes=10-' }), studioAnswer());
    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe('bytes */10');
  });

  it('passes other answers through, and fails clearly on a missing object or an unreadable header', async () => {
    const plain = new Response('{"ok":true}');
    expect(await deliverStoredObject(await bucketWithObject(), browserRequest(), plain)).toBe(plain);
    await expect(deliverStoredObject(new MemoryBucket() as unknown as R2Bucket, browserRequest(), studioAnswer())).rejects.toMatchObject({ code: 'CLOUD_FILE_BLOB_MISSING' });
    const broken = new Response(null, { headers: { [STORED_OBJECT_RESPONSE_HEADER]: '{"key":"x"}' } });
    await expect(deliverStoredObject(await bucketWithObject(), browserRequest(), broken)).rejects.toMatchObject({ code: 'CLOUD_STORED_OBJECT_HEADER_INVALID' });
  });
});
