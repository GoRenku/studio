import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { serveDownloadLink, serveProviderInputLink } from '../routes/links.js';
import { storedFileHoldKey, uploadPlacementKey } from '../storage/bucket-layout.js';
import { memoryEnv } from '../testing/memory-bucket.js';
import { createUploadLink, deletePendingUpload, listPendingUploads, presignR2Put, storeLinkedUpload } from './agent-uploads.js';
import { LINK_LIFETIME_MS, PROVIDER_INPUT_LINK_LIFETIME_MS, signLink, verifyLink } from './link-tokens.js';
import { handleLinksRequest } from './links-api.js';

function linkEnv() {
  const { env, bucket, usage } = memoryEnv();
  Object.assign(env, {
    SESSION_SIGNING_KEY: 'test-session-signing-key',
    PUBLIC_ORIGIN: 'https://app.example.test',
    R2_ACCOUNT_ID: 'account123',
    R2_BUCKET_NAME: 'renku-cloud',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
  });
  return { env, bucket, usage };
}

const scope = { accountId: 'acct-a' };

describe('signed links', () => {
  it('verifies its own links and refuses tampered, expired or wrong-kind ones', async () => {
    const { env } = linkEnv();
    const { token } = await signLink(env, { kind: 'media', accountId: 'acct-a', projectName: 'film', path: 'scenes/previs.mp4' });
    await expect(verifyLink(env, token, 'media')).resolves.toMatchObject({ accountId: 'acct-a', path: 'scenes/previs.mp4' });
    const [payload, signature] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ kind: 'media', accountId: 'acct-b', projectName: 'film', path: 'x', expiresAt: Date.now() + 1000 })).toString('base64url')}.${signature}`;
    await expect(verifyLink(env, forged, 'media')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, `${payload}.${signature}x`, 'media')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, token, 'download')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, token, 'media', Date.now() + LINK_LIFETIME_MS + 1)).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
  });

  it('builds presigned R2 uploads for large files without sending anything', async () => {
    const { env } = linkEnv();
    const url = new URL(await presignR2Put(env, 'accounts/acct-a/uploads/film/u1/take one.mov'));
    expect(url.origin).toBe('https://account123.r2.cloudflarestorage.com');
    expect(url.pathname).toBe('/renku-cloud/accounts/acct-a/uploads/film/u1/take%20one.mov');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
    const large = await createUploadLink(env, scope, { projectName: 'film', fileName: 'take.mov', size: 200 * 1024 ** 2, folder: 'tmp/renders', unpack: false });
    expect(large.uploadUrl.startsWith('https://account123.r2.cloudflarestorage.com/')).toBe(true);
  });

  it('C4: keeps each upload\'s folder and unpack choice from its link, including a large upload sent straight to R2', async () => {
    const { env, bucket } = linkEnv();
    await createUploadLink(env, scope, { projectName: 'film', fileName: 'sources.tar', size: 200 * 1024 ** 2, folder: 'tmp/previs', unpack: true });
    const [uploadId] = [...bucket.objects.keys()].filter((key) => key.includes('/upload-placements/')).map((key) => key.split('/').pop()!);
    // The agent's curl puts the bytes straight into R2; the front door never writes this object itself.
    await bucket.put(`accounts/acct-a/uploads/film/${uploadId}/sources.tar`, 'archive bytes');
    const small = await createUploadLink(env, scope, { projectName: 'film', fileName: 'crop.png', size: 4, folder: 'tmp/crops', unpack: false });
    const grant = await verifyLink(env, small.uploadUrl.split('/cloud/links/upload/')[1]!, 'upload');
    await storeLinkedUpload(env, scope, grant, new Request('https://x', { method: 'PUT', body: 'crop', headers: { 'Content-Length': '4' } }));

    const pending = await listPendingUploads(env, scope);

    expect(pending.map(({ fileName, folder, unpack }) => ({ fileName, folder, unpack })).sort((left, right) => left.fileName.localeCompare(right.fileName))).toEqual([
      { fileName: 'crop.png', folder: 'tmp/crops', unpack: false },
      { fileName: 'sources.tar', folder: 'tmp/previs', unpack: true },
    ]);
    for (const upload of pending) {
      await deletePendingUpload(env, scope, upload.key);
    }
    expect([...bucket.objects.keys()].filter((key) => key.includes('/upload-placements/') || key.includes('/uploads/'))).toEqual([]);
    expect(bucket.objects.has(uploadPlacementKey(scope, 'film', uploadId!))).toBe(false);
  });

  it('refuses an upload link without a plain relative folder', async () => {
    const { env } = linkEnv();
    for (const folder of ['/etc', 'tmp/../../x', '']) {
      const response = await handleLinksRequest(env, scope, new Request('http://links.renku.internal/uploads', { method: 'POST', body: JSON.stringify({ projectName: 'film', fileName: 'a.png', size: 3, folder, unpack: false }) }));
      expect(response.status).toBe(400);
    }
  });

  it('takes a small upload through the front door and hands it to the sandbox once', async () => {
    const { env, usage } = linkEnv();
    const link = await createUploadLink(env, scope, { projectName: 'film', fileName: 'notes.txt', size: 5, folder: 'tmp/uploads', unpack: false });
    expect(link.uploadUrl.startsWith('https://app.example.test/cloud/links/upload/')).toBe(true);
    const grant = await verifyLink(env, link.uploadUrl.split('/cloud/links/upload/')[1]!, 'upload');
    await expect(storeLinkedUpload(env, scope, grant, new Request('https://x', { method: 'PUT', body: 'toolong', headers: { 'Content-Length': '7' } }))).rejects.toMatchObject({ code: 'FRONT_DOOR_UPLOAD_SIZE_MISMATCH' });
    await storeLinkedUpload(env, scope, grant, new Request('https://x', { method: 'PUT', body: 'hello', headers: { 'Content-Length': '5' } }));
    const [pending] = await listPendingUploads(env, scope);
    expect(pending).toMatchObject({ projectName: 'film', fileName: 'notes.txt', size: 5, folder: 'tmp/uploads', unpack: false });
    const read = await handleLinksRequest(env, scope, new Request(`http://links.renku.internal/uploads/${pending!.key}`));
    expect(await read.text()).toBe('hello');
    await deletePendingUpload(env, scope, pending!.key);
    expect(await listPendingUploads(env, scope)).toEqual([]);
    expect(usage.get('acct-a')).toBe(0);
  });

  it('answers only its own host and refuses escaping media paths', async () => {
    const { env } = linkEnv();
    expect((await handleLinksRequest(env, scope, new Request('http://example.com/media', { method: 'POST', body: '{}' }))).status).toBe(404);
    const escaping = await handleLinksRequest(env, scope, new Request('http://links.renku.internal/media', { method: 'POST', body: JSON.stringify({ projectName: 'film', path: '../../etc/passwd' }) }));
    expect(escaping.status).toBe(400);
  });
});

const CLIP = Buffer.from(Array.from({ length: 64 }, (_, index) => index));
const CLIP_HASH = createHash('sha256').update(CLIP).digest('hex');

/** A stored file in project `film`, and a link of `kind` to it made through the links API. */
async function storedFileLink(kind: 'downloads' | 'provider-inputs', body: Record<string, unknown> = {}) {
  const { env, bucket } = linkEnv();
  await bucket.put(`accounts/acct-a/projects/film/stored-files/${CLIP_HASH}`, CLIP);
  const response = await handleLinksRequest(env, scope, new Request(`http://links.renku.internal/${kind}`, {
    method: 'POST',
    body: JSON.stringify({ projectId: 'film', hash: CLIP_HASH, fileName: 'clip.mp4', ...body }),
  }));
  const answer = (await response.json()) as Record<string, unknown>;
  return { env, bucket, status: response.status, answer, link: answer as { url: string; expiresAt: string } };
}

describe('stored file links', () => {
  it('C6: makes 24-hour provider-input links served inline with the content type in their grant', async () => {
    const before = Date.now();
    const { env, link } = await storedFileLink('provider-inputs', { contentType: 'video/mp4' });
    expect(link.url.startsWith('https://app.example.test/cloud/links/provider-input/')).toBe(true);
    expect(Date.parse(link.expiresAt) - before).toBeGreaterThanOrEqual(PROVIDER_INPUT_LINK_LIFETIME_MS - 1000);

    const response = await serveProviderInputLink(new Request(link.url), env);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(response.headers.get('content-disposition')).toBe('inline; filename="clip.mp4"');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(CLIP);
    await expect(verifyLink(env, link.url.split('/provider-input/')[1]!, 'download')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
  });

  it('refuses a provider-input link without a plain content type', async () => {
    const { status, answer } = await storedFileLink('provider-inputs', { contentType: 'video/mp4\r\nSet-Cookie: x' });
    expect(status).toBe(400);
    expect(answer).toMatchObject({ error: { code: 'FRONT_DOOR_LINKS_REQUEST_INVALID' } });
  });

  it('D4: download and provider-input links serve the exact byte range asked for', async () => {
    for (const [kind, serve, body] of [['downloads', serveDownloadLink, {}], ['provider-inputs', serveProviderInputLink, { contentType: 'video/mp4' }]] as const) {
      const { env, link } = await storedFileLink(kind, body);
      const ranged = (range: string) => serve(new Request(link.url, { headers: { Range: range } }), env);

      const middle = await ranged('bytes=4-11');
      expect(middle.status).toBe(206);
      expect(middle.headers.get('content-range')).toBe('bytes 4-11/64');
      expect(middle.headers.get('content-length')).toBe('8');
      expect(Buffer.from(await middle.arrayBuffer())).toEqual(CLIP.subarray(4, 12));
      const tail = await ranged('bytes=-8');
      expect(tail.headers.get('content-range')).toBe('bytes 56-63/64');
      expect(Buffer.from(await tail.arrayBuffer())).toEqual(CLIP.subarray(56));
      const open = await ranged('bytes=60-');
      expect(Buffer.from(await open.arrayBuffer())).toEqual(CLIP.subarray(60));
      const outside = await ranged('bytes=64-70');
      expect(outside.status).toBe(416);
      expect(outside.headers.get('content-range')).toBe('bytes */64');
    }
  });

  it('holds a linked stored file in storage until its newest link expires', async () => {
    const { env, bucket, link } = await storedFileLink('provider-inputs', { contentType: 'image/png' });
    const hold = bucket.objects.get(storedFileHoldKey(scope, 'film', CLIP_HASH));
    expect(hold?.customMetadata.heldUntil).toBe(link.expiresAt);
    await handleLinksRequest(env, scope, new Request('http://links.renku.internal/downloads', { method: 'POST', body: JSON.stringify({ projectId: 'film', hash: CLIP_HASH, fileName: 'clip.mp4' }) }));
    expect(bucket.objects.get(storedFileHoldKey(scope, 'film', CLIP_HASH))?.customMetadata.heldUntil).toBe(link.expiresAt);
  });
});
