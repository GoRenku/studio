import { gzipSync } from 'node:zlib';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { latestSaveKey, savePieceKey } from '../storage/bucket-layout.js';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { requestProjectArchive, serveProjectDownloads } from './project-downloads.js';

vi.mock('../routes/sign-in.js', () => ({
  requireBrowserAccount: async () => ({ accountId: 'acct-a' }),
}));

const ORIGIN = 'https://renku-cloud.test';
const SCOPE = { accountId: 'acct-a' };
const SAVE_ID = '20261112T120000000Z';

interface ForwardCall {
  accountId: string;
  port: string;
  policy: string;
  url: string;
  method: string;
  body: unknown;
}

async function downloadsEnv(answer: () => Promise<Response>) {
  const bucket = new MemoryBucket();
  const calls: ForwardCall[] = [];
  await saveProject(bucket, 'project_harbor', 'harbor-film', ['.renku/backups/one.sqlite', 'cast/ada/portrait.png', 'cast/ada/takes/take-1.mp4', 'screenplay/notes.md', 'readme.txt']);
  await saveProject(bucket, 'project_alley', 'alley-film', ['readme.txt']);
  const env = {
    RENKU_BUCKET: bucket,
    RENKU_SANDBOX: {
      getByName: (accountId: string) => ({
        forward: async (port: string, request: Request, policy: string) => {
          calls.push({ accountId, port, policy, url: request.url, method: request.method, body: await request.json() });
          return await answer();
        },
      }),
    },
  } as unknown as Env;
  return { env, calls };
}

async function saveProject(bucket: MemoryBucket, projectId: string, projectFolder: string, paths: string[]): Promise<void> {
  const record = { saveId: SAVE_ID, projectId, projectFolder, createdAt: '2026-11-12T12:00:00.000Z', fileCount: paths.length, totalBytes: 10 };
  await bucket.put(latestSaveKey(SCOPE, projectId), JSON.stringify(record));
  const fileList = { version: 1, projectId, projectFolder, files: paths.map((path) => ({ path, hash: 'a'.repeat(64), size: 1 })) };
  await bucket.put(savePieceKey(SCOPE, projectId, SAVE_ID, 'file-list'), gzipSync(JSON.stringify(fileList)));
}

function archiveRequest(fields: Record<string, string>, origin: string | null = ORIGIN): Request {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  return new Request(`${ORIGIN}/cloud/downloads/archive`, { method: 'POST', body: form, headers: origin ? { Origin: origin } : {} });
}

const archived = () => Promise.resolve(Response.json({ archiveUrl: `${ORIGIN}/cloud/links/download/token`, expiresAt: '2026-11-12T13:00:00.000Z', files: [] }));

describe('project downloads page', () => {
  let page: string;

  beforeEach(async () => {
    const { env } = await downloadsEnv(archived);
    const response = await serveProjectDownloads(new Request(`${ORIGIN}/cloud/downloads`), env);
    expect(response.status).toBe(200);
    page = await response.text();
  });

  it('C7: lists every saved project with Download project and a picker of the folders its latest save holds', () => {
    expect(page.indexOf('<h2>alley-film</h2>')).toBeLessThan(page.indexOf('<h2>harbor-film</h2>'));
    expect(page.match(/Download project/g)).toHaveLength(2);
    const harbor = page.slice(page.indexOf('<h2>harbor-film</h2>'));
    expect([...harbor.matchAll(/<option value="([^"]+)">/g)].map((match) => match[1])).toEqual(['cast', 'cast/ada', 'cast/ada/takes', 'screenplay']);
    expect(page).not.toContain('.renku');
    expect(page).toContain('href="/cloud/history"');
  });
});

describe('project archive action', () => {
  it('C7: wakes the sandbox, asks for the project archive and sends the browser to its link', async () => {
    const { env, calls } = await downloadsEnv(archived);

    const response = await requestProjectArchive(archiveRequest({ project: 'harbor-film', folder: '' }), env);

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe(`${ORIGIN}/cloud/links/download/token`);
    expect(calls).toEqual([{ accountId: 'acct-a', port: 'control', policy: 'wake', url: 'http://sandbox/project-archives', method: 'POST', body: { projectName: 'harbor-film' } }]);
  });

  it('C7: asks for one folder when the person picks it', async () => {
    const { env, calls } = await downloadsEnv(archived);

    await requestProjectArchive(archiveRequest({ project: 'harbor-film', folder: 'cast/ada' }), env);

    expect(calls[0]!.body).toEqual({ projectName: 'harbor-film', folder: 'cast/ada' });
  });

  it('refuses a request that did not come from the downloads page', async () => {
    const { env, calls } = await downloadsEnv(archived);

    const response = await requestProjectArchive(archiveRequest({ project: 'harbor-film' }, 'https://elsewhere.test'), env);

    expect(response.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('shows the sandbox\'s reason when the archive cannot be made', async () => {
    const { env } = await downloadsEnv(async () => Response.json({ error: { code: 'SANDBOX_DOWNLOAD_NOT_FOUND', message: 'cast/nobody is not a folder in project harbor-film.' } }, { status: 404 }));

    const response = await requestProjectArchive(archiveRequest({ project: 'harbor-film', folder: 'cast/nobody' }), env);

    expect(response.status).toBe(404);
    expect(await response.text()).toContain('cast/nobody is not a folder in project harbor-film.');
  });

  it('shows why the sandbox cannot wake', async () => {
    const { env } = await downloadsEnv(async () => {
      throw new StructuredError({ code: 'FRONT_DOOR_DAILY_HOURS_REACHED', message: 'Your sandbox has used today\'s awake hours.' });
    });

    const response = await requestProjectArchive(archiveRequest({ project: 'harbor-film' }), env);

    expect(response.status).toBe(503);
    expect(await response.text()).toContain('used today&#39;s awake hours');
  });
});
