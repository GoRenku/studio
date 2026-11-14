import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCurrentCloudSession } from './cloud-access-token.js';
import { readCloudSession, resolveCloudSessionPath, writeCloudSession, type CloudSession } from './cloud-session-store.js';
import { signInToRenkuCloud } from './cloud-sign-in.js';

const ORIGIN = 'https://cloud.renku.example';
const AUTHKIT = 'https://signin.renku.example';

/** A stand-in for the front door's resource metadata and AuthKit's metadata, registration and token endpoints. */
function signInService() {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.origin}${url.pathname}`);
    if (url.href === `${ORIGIN}/.well-known/oauth-protected-resource`) {
      return Response.json({ resource: `${ORIGIN}/mcp`, authorization_servers: [AUTHKIT] });
    }
    if (url.href === `${AUTHKIT}/.well-known/oauth-authorization-server`) {
      return Response.json({ authorization_endpoint: `${AUTHKIT}/oauth2/authorize`, token_endpoint: `${AUTHKIT}/oauth2/token`, registration_endpoint: `${AUTHKIT}/oauth2/register` });
    }
    if (url.href === `${AUTHKIT}/oauth2/register`) {
      return Response.json({ client_id: 'client_renku_cli' });
    }
    if (url.href === `${AUTHKIT}/oauth2/token`) {
      const form = new URLSearchParams(String(init?.body));
      return Response.json(form.get('grant_type') === 'refresh_token'
        ? { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 300 }
        : { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 300 });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetcher, calls };
}

let homeDir: string;

beforeEach(async () => {
  homeDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-account-')));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('Renku Cloud sign-in', () => {
  it('signs in through the browser and keeps the tokens readable only by this user', async () => {
    const { fetcher } = signInService();
    let page: URL | null = null;
    const session = await signInToRenkuCloud({
      homeDir,
      origin: ORIGIN,
      fetcher,
      openBrowser: async (url) => {
        page = new URL(url);
        // The person signs in; the sign-in service sends the browser back to the loopback address.
        const callback = new URL(page.searchParams.get('redirect_uri')!);
        callback.searchParams.set('code', 'code-1');
        callback.searchParams.set('state', page.searchParams.get('state')!);
        void fetch(callback);
        return true;
      },
    });
    expect(page!.searchParams.get('resource')).toBe(`${ORIGIN}/mcp`);
    expect(page!.searchParams.get('code_challenge_method')).toBe('S256');
    expect(session).toMatchObject({ origin: ORIGIN, clientId: 'client_renku_cli', accessToken: 'access-1', refreshToken: 'refresh-1' });
    expect(await readCloudSession({ homeDir })).toMatchObject({ accessToken: 'access-1' });
    expect((await fs.stat(resolveCloudSessionPath({ homeDir }))).mode & 0o777).toBe(0o600);
  });

  it('renews an expired access token and asks to sign in when there is no session', async () => {
    const { fetcher } = signInService();
    await expect(readCurrentCloudSession({ homeDir, fetcher })).rejects.toMatchObject({ code: 'CORE_CLOUD_SIGN_IN_REQUIRED' });
    await writeCloudSession(expiredSession(), { homeDir });
    expect((await readCurrentCloudSession({ homeDir, fetcher })).accessToken).toBe('access-2');
    expect(await readCloudSession({ homeDir })).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });
});

function expiredSession(): CloudSession {
  return {
    origin: ORIGIN,
    resource: `${ORIGIN}/mcp`,
    clientId: 'client_renku_cli',
    tokenEndpoint: `${AUTHKIT}/oauth2/token`,
    accessToken: 'access-old',
    refreshToken: 'refresh-old',
    expiresAt: Date.now() - 1000,
  };
}
