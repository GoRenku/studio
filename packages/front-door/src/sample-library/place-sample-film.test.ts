import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { handleStorageRequest } from '../storage/storage-api.js';
import { memoryEnv } from '../testing/memory-bucket.js';
import { SAMPLE_LIBRARY_SCOPE } from './sample-library.js';

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');
const ACCOUNT = { accountId: 'acct-sample' };
const RELEASE = { projectId: 'project_sample', saveId: '20261018T164700000Z' };

function call(env: Env, scope: { accountId: string }, method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}) {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return handleStorageRequest(env, scope, new Request(`http://storage.renku.internal${path}`, {
    method,
    body,
    headers: { ...(bytes === undefined ? {} : { 'Content-Length': String(bytes.length) }), ...headers },
  }));
}

/** Publishes a two-file sample film release into the sample library, the way the operator script does. */
async function publishSample(env: Env) {
  const files = { 'cast/urban.md': 'Urban, a cannon founder', 'locations/walls.png': 'walls' };
  for (const content of Object.values(files)) {
    await call(env, SAMPLE_LIBRARY_SCOPE, 'PUT', `/projects/${RELEASE.projectId}/stored-files/${hashOf(content)}`, content);
  }
  const fileList = { version: 1, projectId: RELEASE.projectId, projectFolder: 'sample-project', files: Object.entries(files).map(([path, content]) => ({ path, hash: hashOf(content), size: content.length, modifiedMs: 0 })) };
  await call(env, SAMPLE_LIBRARY_SCOPE, 'PUT', `/projects/${RELEASE.projectId}/saves/${RELEASE.saveId}/database`, gzipSync('database'));
  await call(env, SAMPLE_LIBRARY_SCOPE, 'PUT', `/projects/${RELEASE.projectId}/saves/${RELEASE.saveId}/file-list`, gzipSync(JSON.stringify(fileList)));
  await call(env, SAMPLE_LIBRARY_SCOPE, 'POST', `/projects/${RELEASE.projectId}/saves/${RELEASE.saveId}/record`, JSON.stringify({ expectedLatest: null, projectFolder: 'sample-project', fileCount: 2, totalBytes: 28 }), { 'Content-Type': 'application/json' });
  return files;
}

const place = (env: Env, body: object = RELEASE) => call(env, ACCOUNT, 'POST', '/sample-film/placements', JSON.stringify(body), { 'Content-Type': 'application/json' });

describe('sample film placement', () => {
  it('copies the shown release into the account inside storage and records it', async () => {
    const { env } = memoryEnv();
    const files = await publishSample(env);
    const response = await place(env);
    expect(response.status).toBe(201);
    expect(((await response.json()) as { placed: { projectFolder: string; saveId: string } }).placed).toMatchObject({ projectFolder: 'sample-project', saveId: RELEASE.saveId });
    for (const content of Object.values(files)) {
      expect(await (await call(env, ACCOUNT, 'GET', `/projects/${RELEASE.projectId}/stored-files/${hashOf(content)}`)).text()).toBe(content);
    }
    const projects = (await (await call(env, ACCOUNT, 'GET', '/projects')).json()) as { projects: Array<{ latest: { saveId: string } }> };
    expect(projects.projects.map((project) => project.latest.saveId)).toEqual([RELEASE.saveId]);
    expect((await call(env, ACCOUNT, 'GET', `/projects/${RELEASE.projectId}/saves/${RELEASE.saveId}/database`)).status).toBe(200);
  });

  it('refuses a second placement and a release that is not published', async () => {
    const { env } = memoryEnv();
    await publishSample(env);
    await place(env);
    const again = await place(env);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe('FRONT_DOOR_SAMPLE_FILM_EXISTS');

    const { env: empty } = memoryEnv();
    const missing = await place(empty);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('FRONT_DOOR_SAMPLE_LIBRARY_MISSING');
  });
});
