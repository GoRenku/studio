import { describe, expect, it } from 'vitest';
import { LINK_LIFETIME_MS, PROVIDER_INPUT_LINK_LIFETIME_MS, linkUrl, signLink, verifyLink } from './link-tokens.js';

const env = { SESSION_SIGNING_KEY: 'test-session-signing-key', PUBLIC_ORIGIN: 'https://app.example.test' } as unknown as Env;

describe('signed links', () => {
  it('verifies its own links and refuses tampered, expired or wrong-kind ones', async () => {
    const blob = { blobKey: 'accounts/acct-a/projects/p1/blobs/b1', sha256: 'a'.repeat(64), size: 12, fileName: 'previs.mp4' };
    const { token } = await signLink(env, { kind: 'media', accountId: 'acct-a', contentType: 'video/mp4', ...blob });
    await expect(verifyLink(env, token, 'media')).resolves.toMatchObject({ accountId: 'acct-a', blobKey: blob.blobKey, contentType: 'video/mp4' });
    const [payload, signature] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ kind: 'media', accountId: 'acct-b', contentType: 'video/mp4', ...blob, expiresAt: Date.now() + 1000 })).toString('base64url')}.${signature}`;
    await expect(verifyLink(env, forged, 'media')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, `${payload}.${signature}x`, 'media')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, token, 'download')).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
    await expect(verifyLink(env, token, 'media', Date.now() + LINK_LIFETIME_MS + 1)).rejects.toMatchObject({ code: 'FRONT_DOOR_LINK_INVALID' });
  });

  it('gives provider-input links a day and the others an hour, at the public origin', async () => {
    const now = Date.now();
    const blob = { blobKey: 'accounts/acct-a/projects/p1/blobs/b1', sha256: 'a'.repeat(64), size: 12, fileName: 'clip.mp4' };
    const providerInput = await signLink(env, { kind: 'provider-input', accountId: 'acct-a', contentType: 'video/mp4', ...blob }, now);
    const download = await signLink(env, { kind: 'download', accountId: 'acct-a', ...blob }, now);
    expect(Date.parse(providerInput.expiresAt) - now).toBe(PROVIDER_INPUT_LINK_LIFETIME_MS);
    expect(Date.parse(download.expiresAt) - now).toBe(LINK_LIFETIME_MS);
    expect(linkUrl(env, 'download', download.token)).toBe(`https://app.example.test/cloud/links/download/${download.token}`);
  });
});
