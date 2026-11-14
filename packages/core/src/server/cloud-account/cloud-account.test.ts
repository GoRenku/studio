import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeConfig } from '../testing/project-data-fixtures.js';
import { createSampleFilmFixture } from '../testing/sample-film-fixtures.js';
import { readCurrentCloudSession } from './cloud-access-token.js';
import { uploadProjectToRenkuCloud } from './cloud-project-upload.js';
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

describe('renku cloud upload', () => {
  let fixtureDir: string;

  beforeAll(async () => {
    fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-upload-fixture-'));
    await createSampleFilmFixture(fixtureDir);
  });

  it('checks first, sends only the files storage lacks, then records the save', async () => {
    const storageRoot = path.join(fixtureDir, 'fixture-library');
    await writeConfig(homeDir, storageRoot);
    await writeCloudSession({ ...expiredSession(), accessToken: 'access-live', expiresAt: Date.now() + 3_600_000 }, { homeDir });
    const requests: string[] = [];
    const stored = new Set<string>();
    vi.stubGlobal('fetch', async (input: string, init?: Parameters<typeof fetch>[1]) => {
      const url = new URL(input);
      const method = init?.method ?? 'GET';
      expect(url.href.startsWith(`${ORIGIN}/cloud/project-uploads/`)).toBe(true);
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer access-live');
      const path = url.pathname.slice('/cloud/project-uploads'.length);
      requests.push(`${method} ${path.replace(/[0-9a-f]{64}/, '<hash>').replace(/saves\/[^/]+/, 'saves/<save>')}`);
      if (method === 'HEAD') {
        return new Response(null, { status: stored.has(path) ? 200 : 404 });
      }
      if (method === 'PUT' && path.includes('/stored-files/')) {
        stored.add(path);
        return Response.json({ stored: 'new' }, { status: 201 });
      }
      if (path.endsWith('/record')) {
        const body = JSON.parse(String(init?.body)) as { projectFolder: string; fileCount: number; totalBytes: number };
        return Response.json({ recorded: { saveId: path.split('/')[4], projectId: path.split('/')[2], createdAt: '2026-11-13T00:00:00Z', ...body } }, { status: 201 });
      }
      return Response.json({ ok: true }, { status: method === 'POST' ? 200 : 201 });
    });
    const report = await uploadProjectToRenkuCloud({ homeDir, projectName: 'sample-project' });
    expect(report).toMatchObject({ projectName: 'sample-project', origin: ORIGIN, sentFiles: report.fileCount });
    expect(requests[0]).toBe(`POST /projects/${report.projectId}/upload-check`);
    expect(requests.at(-1)).toBe(`POST /projects/${report.projectId}/saves/<save>/record`);
    expect(requests).toContain(`PUT /projects/${report.projectId}/saves/<save>/database`);
  });

  it('refuses a project that is not in the library before contacting Renku Cloud', async () => {
    await writeConfig(homeDir, path.join(homeDir, 'library'));
    await writeCloudSession({ ...expiredSession(), expiresAt: Date.now() + 3_600_000 }, { homeDir });
    await expect(uploadProjectToRenkuCloud({ homeDir, projectName: 'no-such-film' })).rejects.toMatchObject({ code: 'CORE_CLOUD_UPLOAD_PROJECT_MISSING' });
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
