import { StructuredError } from '@gorenku/studio-diagnostics';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { requestTokens } from './cloud-sign-in.js';
import { readCloudSession, writeCloudSession, type CloudSession } from './cloud-session-store.js';

/** Refresh a little before the access token runs out, so a long upload never starts with a stale one. */
const REFRESH_MARGIN_MS = 60_000;

/** The signed-in Renku Cloud session with a current access token, refreshed and saved when needed. */
export async function readCurrentCloudSession(options: RenkuConfigPathOptions & { fetcher?: typeof fetch } = {}): Promise<CloudSession> {
  const session = await readCloudSession(options);
  if (!session) {
    throw signInRequired('This computer is not signed in to Renku Cloud.');
  }
  if (session.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
    return session;
  }
  if (!session.refreshToken) {
    throw signInRequired('The Renku Cloud sign-in on this computer has expired.');
  }
  let tokens: Awaited<ReturnType<typeof requestTokens>>;
  try {
    tokens = await requestTokens(options.fetcher ?? fetch, session.tokenEndpoint, {
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      client_id: session.clientId,
      resource: session.resource,
    });
  } catch {
    throw signInRequired('The Renku Cloud sign-in on this computer could not be renewed.');
  }
  const refreshed = { ...session, ...tokens };
  await writeCloudSession(refreshed, options);
  return refreshed;
}

function signInRequired(message: string): StructuredError {
  return new StructuredError({ code: 'CORE_CLOUD_SIGN_IN_REQUIRED', message, suggestion: 'Run `renku cloud sign-in`, then try again.' });
}

/**
 * Authorization for a run of requests, such as one upload: the session is read
 * once and renewed once when it nears expiry, however many requests run at a time.
 */
export function createCloudAuthorization(options: RenkuConfigPathOptions & { fetcher?: typeof fetch } = {}): {
  session: () => Promise<CloudSession>;
  headers: () => Promise<Readonly<Record<string, string>>>;
} {
  let current: Promise<CloudSession> | null = null;
  const session = () => {
    current = current
      ? current.then((known) => (known.expiresAt - REFRESH_MARGIN_MS > Date.now() ? known : readCurrentCloudSession(options)))
      : readCurrentCloudSession(options);
    return current;
  };
  return { session, headers: async () => ({ Authorization: `Bearer ${(await session()).accessToken}` }) };
}
