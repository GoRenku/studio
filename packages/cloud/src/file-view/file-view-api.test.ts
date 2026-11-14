import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { handleStorageRequest } from '../storage/storage-api.js';
import { memoryEnv } from '../testing/memory-bucket.js';
import { handleFileViewRequest } from './file-view-api.js';
import { pinSavedView } from './saved-view-pin.js';
import { SAMPLE_LIBRARY_SCOPE } from '../sample-library/sample-library.js';

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');
let accountCounter = 0;

function storage(env: Env, scope: { accountId: string }, method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}) {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return handleStorageRequest(env, scope, new Request(`http://storage.renku.internal${path}`, {
    method,
    body,
    headers: { ...(bytes === undefined ? {} : { 'Content-Length': String(bytes.length) }), ...headers },
  }));
}

/** Saves one project into a storage scope through the storage API, the way the Saver does. */
async function saveProjectInto(env: Env, scope: { accountId: string }, projectId: string, projectFolder: string, files: Record<string, string>) {
  for (const content of Object.values(files)) {
    await storage(env, scope, 'PUT', `/projects/${projectId}/stored-files/${hashOf(content)}`, content);
  }
  const fileList = { version: 1, projectId, projectFolder, files: Object.entries(files).map(([path, content]) => ({ path, hash: hashOf(content), size: content.length, modifiedMs: 1_794_000_000_000 })) };
  await storage(env, scope, 'PUT', `/projects/${projectId}/saves/20261113T163726977Z/database`, gzipSync('database'));
  await storage(env, scope, 'PUT', `/projects/${projectId}/saves/20261113T163726977Z/file-list`, gzipSync(JSON.stringify(fileList)));
  await storage(env, scope, 'POST', `/projects/${projectId}/saves/20261113T163726977Z/record`, JSON.stringify({ expectedLatest: null, projectFolder, fileCount: Object.keys(files).length, totalBytes: 1 }), { 'Content-Type': 'application/json' });
}

/** An account holding one saved project, `Basilica`, with two cast files, one location file and one temporary file. */
async function savedAccount() {
  const { env } = memoryEnv();
  const scope = { accountId: `acct-view-${++accountCounter}` };
  await saveProjectInto(env, scope, 'project_basilica', 'Basilica', { 'cast/ada.md': 'Ada, a cartographer', 'cast/ben.md': 'Ben', 'locations/nave.png': '0123456789' });
  await storage(env, scope, 'PUT', '/projects/project_basilica/temporary-files/notes/plan.md', 'plan', { 'X-Renku-Modified-At': '2026-11-13T10:00:00.000Z' });
  const pin = await pinSavedView(env, scope);
  const view = async (method: string, path: string, headers: Record<string, string> = {}, viewScope = scope) =>
    handleFileViewRequest(env, { ...viewScope, pin: viewScope === scope ? pin : await pinSavedView(env, viewScope) }, new Request(`http://files.renku.internal${path}`, { method, headers }));
  return { env, scope, view };
}

describe('saved-file view', () => {
  it('lists project folders at the top and files and folders inside a project', async () => {
    const { view } = await savedAccount();
    const top = await (await view('GET', '/project-files?list-type=2&prefix=&delimiter=/')).text();
    expect(top).toContain('<CommonPrefixes><Prefix>Basilica/</Prefix></CommonPrefixes>');
    const project = await (await view('GET', '/project-files?list-type=2&prefix=Basilica/&delimiter=/')).text();
    expect([...project.matchAll(/<Prefix>([^<]+)<\/Prefix>/g)].map((match) => match[1])).toEqual(['Basilica/', 'Basilica/cast/', 'Basilica/locations/', 'Basilica/tmp/']);
    const cast = await (await view('GET', '/project-files?list-type=2&prefix=Basilica/cast/&delimiter=/')).text();
    expect([...cast.matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1])).toEqual(['Basilica/cast/ada.md', 'Basilica/cast/ben.md']);
    expect(cast).toContain(`<ETag>"${hashOf('Ada, a cartographer')}"</ETag>`);
  });

  it('pages a listing with continuation tokens', async () => {
    const { view } = await savedAccount();
    const first = await (await view('GET', '/project-files?list-type=2&prefix=Basilica/cast/&delimiter=/&max-keys=1')).text();
    expect(first).toContain('<Key>Basilica/cast/ada.md</Key>');
    expect(first).toContain('<IsTruncated>true</IsTruncated>');
    const token = /<NextContinuationToken>([^<]+)</.exec(first)![1]!;
    const second = await (await view('GET', `/project-files?list-type=2&prefix=Basilica/cast/&delimiter=/&max-keys=1&continuation-token=${encodeURIComponent(token)}`)).text();
    expect(second).toContain('<Key>Basilica/cast/ben.md</Key>');
    expect(second).toContain('<IsTruncated>false</IsTruncated>');
  });

  it('describes files and folders by HEAD, and serves whole and ranged reads', async () => {
    const { view } = await savedAccount();
    const head = await view('HEAD', '/project-files/Basilica/locations/nave.png');
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Length')).toBe('10');
    expect(head.headers.get('x-amz-meta-mtime')).toBe('1794000000');
    expect((await view('HEAD', '/project-files/Basilica/cast/')).headers.get('Content-Type')).toBe('application/x-directory');
    expect((await view('HEAD', '/project-files/Basilica/cast')).status).toBe(404);
    expect(await (await view('GET', '/project-files/Basilica/cast/ada.md')).text()).toBe('Ada, a cartographer');
    const ranged = await view('GET', '/project-files/Basilica/locations/nave.png', { Range: 'bytes=2-5' });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(await ranged.text()).toBe('2345');
  });

  it('shows temporary files under tmp/ and never the project database', async () => {
    const { view } = await savedAccount();
    expect(await (await view('GET', '/project-files/Basilica/tmp/notes/plan.md')).text()).toBe('plan');
    expect((await view('HEAD', '/project-files/Basilica/.renku/project.sqlite')).status).toBe(404);
  });

  it('refuses writes and keeps each account to its own saves', async () => {
    const { view } = await savedAccount();
    for (const method of ['PUT', 'DELETE', 'POST']) {
      expect((await view(method, '/project-files/Basilica/cast/ada.md')).status).toBe(403);
    }
    const stranger = { accountId: `acct-view-${++accountCounter}` };
    expect((await view('GET', '/project-files/Basilica/cast/ada.md', {}, stranger)).status).toBe(404);
    const strangerTop = await (await view('GET', '/project-files?list-type=2&prefix=&delimiter=/', {}, stranger)).text();
    expect(strangerTop).not.toContain('Basilica');
  });

  it('leaves out temporary files stored after the pin', async () => {
    const { env, scope } = await savedAccount();
    const earlier = await pinSavedView(env, scope, 0);
    const response = await handleFileViewRequest(env, { ...scope, pin: earlier }, new Request('http://files.renku.internal/project-files/Basilica/tmp/notes/plan.md'));
    expect(response.status).toBe(404);
  });
});

describe('saved-view pin', () => {
  it('shows the published sample film from the sample library until the account has its own', async () => {
    const { env } = memoryEnv();
    const scope = { accountId: `acct-view-${++accountCounter}` };
    await saveProjectInto(env, SAMPLE_LIBRARY_SCOPE, 'project_sample', 'sample-project', { 'cast/urban.md': 'Urban, a cannon founder' });
    const pin = await pinSavedView(env, scope);
    expect(pin.projects).toEqual([{ projectFolder: 'sample-project', projectId: 'project_sample', saveId: '20261113T163726977Z', source: 'sample-library' }]);
    const file = await handleFileViewRequest(env, { ...scope, pin }, new Request('http://files.renku.internal/project-files/sample-project/cast/urban.md'));
    expect(await file.text()).toBe('Urban, a cannon founder');

    await saveProjectInto(env, scope, 'project_sample', 'sample-project', { 'cast/urban.md': 'Urban, a cannon founder' });
    expect((await pinSavedView(env, scope)).projects.map((project) => project.source)).toEqual(['account']);
  });
});
