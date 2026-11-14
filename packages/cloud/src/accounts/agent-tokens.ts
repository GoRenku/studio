import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { StructuredError } from '@gorenku/studio-diagnostics';

const keySets = new Map<string, JWTVerifyGetKey>();

function authkitKeys(env: Env): JWTVerifyGetKey {
  let keys = keySets.get(env.AUTHKIT_DOMAIN);
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/oauth2/jwks', env.AUTHKIT_DOMAIN));
    keySets.set(env.AUTHKIT_DOMAIN, keys);
  }
  return keys;
}

/**
 * Checks an AuthKit access token sent by an MCP client. The audience must be
 * this front door's /mcp resource, as WorkOS issues it for resource indicators.
 */
export async function verifyAgentToken(env: Env, request: Request, resource: string): Promise<{ workosUserId: string }> {
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) {
    throw new StructuredError({ code: 'FRONT_DOOR_SIGN_IN_REQUIRED', message: 'Sign in to Renku Cloud to use its tools.' });
  }
  try {
    const { payload } = await jwtVerify(token, authkitKeys(env), { issuer: env.AUTHKIT_DOMAIN, audience: resource });
    if (typeof payload.sub !== 'string') {
      throw new Error('missing subject');
    }
    return { workosUserId: payload.sub };
  } catch {
    throw new StructuredError({
      code: 'FRONT_DOOR_TOKEN_INVALID',
      message: 'The Renku Cloud sign-in token is invalid or expired.',
      suggestion: 'Sign in to Renku Cloud again from your AI app.',
    });
  }
}
