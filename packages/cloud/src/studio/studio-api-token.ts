import type { StudioRuntimeToken } from '@gorenku/studio/server-runtime-token';

const encoder = new TextEncoder();
const tokens = new Map<string, Promise<StudioRuntimeToken>>();

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function deriveStudioApiToken(signingKey: string, accountId: string): Promise<StudioRuntimeToken> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`renku-studio-api-token-v1/${accountId}`));
  return { value: base64url(new Uint8Array(signature)) };
}

/**
 * The Studio API token of one account. Studio's mutation routes require it
 * as a header that only Studio's own page can send; the front door writes it
 * into the page and every object of the account checks it, so all of them
 * derive the same token from the session signing secret.
 */
export function studioApiTokenFor(env: Pick<Env, 'SESSION_SIGNING_KEY'>, accountId: string): Promise<StudioRuntimeToken> {
  const cacheKey = `${accountId}\n${env.SESSION_SIGNING_KEY}`;
  let token = tokens.get(cacheKey);
  if (!token) {
    token = deriveStudioApiToken(env.SESSION_SIGNING_KEY, accountId);
    tokens.set(cacheKey, token);
  }
  return token;
}
