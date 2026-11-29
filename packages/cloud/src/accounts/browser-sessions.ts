import { SignJWT, jwtVerify } from 'jose';
import type { RenkuAccount } from './accounts.js';

const SESSION_COOKIE = 'renku_session';
const SESSION_DAYS = 7;
const ISSUER = 'renku-front-door';

/** What the browser's session cookie proves: a signed-in, invited WorkOS user and their account. */
export interface BrowserSession {
  account: RenkuAccount;
  workosSessionId?: string;
}

function signingKey(env: Env): Uint8Array {
  return new TextEncoder().encode(env.SESSION_SIGNING_KEY);
}

export async function createSessionCookie(env: Env, session: BrowserSession, secure: boolean): Promise<string> {
  const token = await new SignJWT({ accountId: session.account.accountId, email: session.account.email, ...(session.workosSessionId ? { sid: session.workosSessionId } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.account.workosUserId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(signingKey(env));
  return cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400, secure);
}

export function clearSessionCookie(secure: boolean): string {
  return cookie(SESSION_COOKIE, '', 0, secure);
}

export async function readBrowserSession(env: Env, request: Request): Promise<BrowserSession | undefined> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) {
    return undefined;
  }
  try {
    const { payload } = await jwtVerify(token, signingKey(env), { issuer: ISSUER, algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.accountId !== 'string' || typeof payload.email !== 'string') {
      return undefined;
    }
    return {
      account: { accountId: payload.accountId, workosUserId: payload.sub, email: payload.email },
      workosSessionId: typeof payload.sid === 'string' ? payload.sid : undefined,
    };
  } catch {
    // Expired or tampered cookies simply mean "not signed in".
    return undefined;
  }
}

export function cookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`, ...(secure ? ['Secure'] : [])].join('; ');
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('Cookie') ?? '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      return rest.join('=');
    }
  }
  return undefined;
}
