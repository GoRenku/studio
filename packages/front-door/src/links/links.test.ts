import { describe, expect, it } from 'vitest';
import { memoryEnv } from '../testing/memory-bucket.js';
import { createUploadLink, deletePendingUpload, listPendingUploads, presignR2Put, storeLinkedUpload } from './agent-uploads.js';
import { LINK_LIFETIME_MS, signLink, verifyLink } from './link-tokens.js';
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
    const large = await createUploadLink(env, scope, { projectName: 'film', fileName: 'take.mov', size: 200 * 1024 ** 2 });
    expect(large.uploadUrl.startsWith('https://account123.r2.cloudflarestorage.com/')).toBe(true);
  });

  it('takes a small upload through the front door and hands it to the sandbox once', async () => {
    const { env, usage } = linkEnv();
    const link = await createUploadLink(env, scope, { projectName: 'film', fileName: 'notes.txt', size: 5 });
    expect(link.uploadUrl.startsWith('https://app.example.test/cloud/links/upload/')).toBe(true);
    const grant = await verifyLink(env, link.uploadUrl.split('/cloud/links/upload/')[1]!, 'upload');
    await expect(storeLinkedUpload(env, scope, grant, new Request('https://x', { method: 'PUT', body: 'toolong', headers: { 'Content-Length': '7' } }))).rejects.toMatchObject({ code: 'FRONT_DOOR_UPLOAD_SIZE_MISMATCH' });
    await storeLinkedUpload(env, scope, grant, new Request('https://x', { method: 'PUT', body: 'hello', headers: { 'Content-Length': '5' } }));
    const [pending] = await listPendingUploads(env, scope);
    expect(pending).toMatchObject({ projectName: 'film', fileName: 'notes.txt', size: 5 });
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
