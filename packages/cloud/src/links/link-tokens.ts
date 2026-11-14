import { StructuredError } from '@gorenku/studio-diagnostics';

/** Links are valid for one hour, apart from provider-input links. */
export const LINK_LIFETIME_MS = 60 * 60_000;
/** A provider may fetch its reference inputs long after the request was made, so these links last a day. */
export const PROVIDER_INPUT_LINK_LIFETIME_MS = 24 * 60 * 60_000;

/** What a signed link grants, always for one account. */
export type LinkGrant =
  | { kind: 'media'; accountId: string; projectName: string; path: string }
  | { kind: 'download'; accountId: string; projectId: string; hash: string; fileName: string }
  | { kind: 'provider-input'; accountId: string; projectId: string; hash: string; fileName: string; contentType: string }
  | { kind: 'upload'; accountId: string; projectName: string; uploadId: string; fileName: string; size: number };

const LINK_LIFETIMES_MS: Readonly<Record<LinkGrant['kind'], number>> = {
  media: LINK_LIFETIME_MS,
  download: LINK_LIFETIME_MS,
  'provider-input': PROVIDER_INPUT_LINK_LIFETIME_MS,
  upload: LINK_LIFETIME_MS,
};

type SignedGrant = LinkGrant & { expiresAt: number };

const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

/** Link signatures use their own key, derived from the session signing secret. */
function linkKey(env: Env): Promise<CryptoKey> {
  let key = keys.get(env.SESSION_SIGNING_KEY);
  if (!key) {
    key = (async () => {
      const base = await crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SIGNING_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const derived = await crypto.subtle.sign('HMAC', base, encoder.encode('renku-links-v1'));
      return await crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    })();
    keys.set(env.SESSION_SIGNING_KEY, key);
  }
  return key;
}

export async function signLink(env: Env, grant: LinkGrant, now = Date.now()): Promise<{ token: string; expiresAt: string }> {
  const signed: SignedGrant = { ...grant, expiresAt: now + LINK_LIFETIMES_MS[grant.kind] };
  const payload = base64url(encoder.encode(JSON.stringify(signed)));
  const signature = base64url(new Uint8Array(await crypto.subtle.sign('HMAC', await linkKey(env), encoder.encode(payload))));
  return { token: `${payload}.${signature}`, expiresAt: new Date(signed.expiresAt).toISOString() };
}

export async function verifyLink<K extends LinkGrant['kind']>(env: Env, token: string, kind: K, now = Date.now()): Promise<Extract<LinkGrant, { kind: K }>> {
  const [payload, signature, ...rest] = token.split('.');
  const invalid = new StructuredError({ code: 'FRONT_DOOR_LINK_INVALID', message: 'This Renku link is not valid or has expired.', suggestion: 'Ask your agent for a new link.' });
  if (!payload || !signature || rest.length > 0) {
    throw invalid;
  }
  const valid = await crypto.subtle.verify('HMAC', await linkKey(env), fromBase64url(signature), encoder.encode(payload)).catch(() => false);
  if (!valid) {
    throw invalid;
  }
  const grant = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as SignedGrant;
  if (grant.kind !== kind || grant.expiresAt < now) {
    throw invalid;
  }
  return grant as unknown as Extract<LinkGrant, { kind: K }>;
}

export function linkUrl(env: Env, kind: LinkGrant['kind'], token: string): string {
  return `${env.PUBLIC_ORIGIN}/cloud/links/${kind}/${token}`;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64url(value: string): Uint8Array {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
