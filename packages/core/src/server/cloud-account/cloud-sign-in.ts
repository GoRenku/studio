import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { writeCloudSession, type CloudSession } from './cloud-session-store.js';

export const DEFAULT_CLOUD_ORIGIN = 'https://app.gorenku.com';
const SIGN_IN_WAIT_MS = 5 * 60_000;

export interface CloudSignInInput extends RenkuConfigPathOptions {
  origin?: string;
  /** Opens the sign-in page in the person's browser; false when it could not, and the page address is shown instead. */
  openBrowser: (url: string) => Promise<boolean>;
  /** Called with the sign-in page address, so it can be shown when no browser opens. */
  onSignInPage?: (url: string, opened: boolean) => void;
  fetcher?: typeof fetch;
}

interface AuthorizationServer {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
}

/**
 * Signs this computer in to Renku Cloud the way an AI app does: the front
 * door names its sign-in service, Renku registers itself there with a
 * one-time loopback address, and the person signs in in their browser.
 * The tokens are kept in the Renku Cloud session file.
 */
export async function signInToRenkuCloud(input: CloudSignInInput): Promise<CloudSession> {
  const fetcher = input.fetcher ?? fetch;
  const origin = (input.origin ?? DEFAULT_CLOUD_ORIGIN).replace(/\/+$/, '');
  const resourceMetadata = await readJson<{ resource: string; authorization_servers: string[] }>(fetcher, `${origin}/.well-known/oauth-protected-resource`);
  const authorizationServer = resourceMetadata.authorization_servers?.[0];
  if (!resourceMetadata.resource || !authorizationServer) {
    throw signInFailure(`${origin} did not name a Renku Cloud sign-in service.`);
  }
  const server = await readJson<AuthorizationServer>(fetcher, `${authorizationServer.replace(/\/+$/, '')}/.well-known/oauth-authorization-server`);
  const callback = await startCallbackListener();
  try {
    const client = await readJson<{ client_id: string }>(fetcher, server.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Renku',
        redirect_uris: [callback.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    });
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(16).toString('base64url');
    const page = new URL(server.authorization_endpoint);
    for (const [name, value] of Object.entries({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: callback.redirectUri,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state,
      resource: resourceMetadata.resource,
      scope: 'openid email offline_access',
    })) {
      page.searchParams.set(name, value);
    }
    const opened = await input.openBrowser(page.href);
    input.onSignInPage?.(page.href, opened);
    const code = await callback.waitForCode(state);
    const tokens = await requestTokens(fetcher, server.token_endpoint, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: callback.redirectUri,
      client_id: client.client_id,
      code_verifier: verifier,
      resource: resourceMetadata.resource,
    });
    const session: CloudSession = {
      origin,
      resource: resourceMetadata.resource,
      clientId: client.client_id,
      tokenEndpoint: server.token_endpoint,
      ...tokens,
    };
    await writeCloudSession(session, input);
    return session;
  } finally {
    callback.close();
  }
}

/** Exchanges a code or refresh token for tokens at the sign-in service. */
export async function requestTokens(fetcher: typeof fetch, tokenEndpoint: string, form: Record<string, string>): Promise<Pick<CloudSession, 'accessToken' | 'refreshToken' | 'expiresAt'>> {
  const tokens = await readJson<{ access_token: string; refresh_token?: string; expires_in?: number }>(fetcher, tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? form.refresh_token ?? null,
    expiresAt: Date.now() + (tokens.expires_in ?? 300) * 1000,
  };
}

interface CallbackListener {
  redirectUri: string;
  waitForCode: (state: string) => Promise<string>;
  close: () => void;
}

/** A one-time listener on this computer's loopback address for the sign-in service's answer. */
async function startCallbackListener(): Promise<CallbackListener> {
  let deliver: (url: URL) => void = () => {};
  const arrived = new Promise<URL>((resolve) => {
    deliver = resolve;
  });
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Renku</title><p style="font-family:sans-serif">Renku is signed in to Renku Cloud. You can close this tab.</p>');
    deliver(url);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    redirectUri: `http://127.0.0.1:${port}/callback`,
    waitForCode: async (state) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(signInFailure('No sign-in arrived within five minutes.')), SIGN_IN_WAIT_MS);
      });
      try {
        const url = await Promise.race([arrived, timeout]);
        if (url.searchParams.get('state') !== state) {
          throw signInFailure('The sign-in answer did not match this sign-in.');
        }
        const code = url.searchParams.get('code');
        if (!code) {
          throw signInFailure(`The sign-in service refused: ${url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? 'no code'}.`);
        }
        return code;
      } finally {
        clearTimeout(timer);
      }
    },
    close: () => server.close(),
  };
}

async function readJson<T>(fetcher: typeof fetch, url: string, init?: Parameters<typeof fetch>[1]): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    throw signInFailure(`Could not reach ${new URL(url).origin}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw signInFailure(`${new URL(url).origin} answered HTTP ${response.status} for ${new URL(url).pathname}: ${(await response.text()).slice(0, 200)}`);
  }
  return (await response.json()) as T;
}

function signInFailure(message: string): StructuredError {
  return new StructuredError({ code: 'CORE_CLOUD_SIGN_IN_FAILED', message, suggestion: 'Run `renku cloud sign-in` again.' });
}
