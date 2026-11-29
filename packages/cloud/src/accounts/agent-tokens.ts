import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { RenkuAccount } from './accounts.js';

const keySets = new Map<string, JWTVerifyGetKey>();

/** Agent tokens the operator issues, for checks that run without WorkOS. */
const OPERATOR_AGENT_TOKEN_ISSUER = 'renku-front-door-operator';
const OPERATOR_AGENT_TOKEN_MINUTES = 60;

function authkitKeys(env: Env): JWTVerifyGetKey {
  let keys = keySets.get(env.AUTHKIT_DOMAIN);
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/oauth2/jwks', env.AUTHKIT_DOMAIN));
    keySets.set(env.AUTHKIT_DOMAIN, keys);
  }
  return keys;
}

/** Operator agent tokens are signed with their own key, derived from the operator secret. */
async function operatorAgentTokenKey(operatorToken: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(operatorToken), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('renku-operator-agent-token-v1')));
}

/**
 * An agent token for an invited person's account, signed by this front door
 * for its /mcp resource, valid one hour. Only the operator routes issue
 * them, and only while the OPERATOR_TOKEN secret is set.
 */
export async function createOperatorAgentToken(env: Env, account: RenkuAccount, resource: string): Promise<{ token: string; expiresAt: string }> {
  const expires = new Date(Date.now() + OPERATOR_AGENT_TOKEN_MINUTES * 60_000);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(account.workosUserId)
    .setIssuer(OPERATOR_AGENT_TOKEN_ISSUER)
    .setAudience(resource)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(await operatorAgentTokenKey(env.OPERATOR_TOKEN));
  return { token, expiresAt: expires.toISOString() };
}

async function verifySubject(env: Env, token: string, resource: string): Promise<string> {
  const operatorSigned = decodeProtectedHeader(token).alg === 'HS256';
  if (operatorSigned && !env.OPERATOR_TOKEN) throw new Error('operator tokens are off');
  const { payload } = operatorSigned
    ? await jwtVerify(token, await operatorAgentTokenKey(env.OPERATOR_TOKEN), { issuer: OPERATOR_AGENT_TOKEN_ISSUER, audience: resource, algorithms: ['HS256'] })
    : await jwtVerify(token, authkitKeys(env), { issuer: env.AUTHKIT_DOMAIN, audience: resource });
  if (typeof payload.sub !== 'string') throw new Error('missing subject');
  return payload.sub;
}

/**
 * Checks the access token an MCP client sends. The audience must be this
 * front door's /mcp resource, as WorkOS issues it for resource indicators;
 * while the operator secret is set, the operator's own agent tokens count too.
 */
export async function verifyAgentToken(env: Env, request: Request, resource: string): Promise<{ workosUserId: string }> {
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) {
    throw new StructuredError({ code: 'FRONT_DOOR_SIGN_IN_REQUIRED', message: 'Sign in to Renku Cloud to use its tools.' });
  }
  try {
    return { workosUserId: await verifySubject(env, token, resource) };
  } catch {
    throw new StructuredError({
      code: 'FRONT_DOOR_TOKEN_INVALID',
      message: 'The Renku Cloud sign-in token is invalid or expired.',
      suggestion: 'Sign in to Renku Cloud again from your AI app.',
    });
  }
}
