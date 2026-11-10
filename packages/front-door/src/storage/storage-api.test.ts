import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { memoryEnv } from '../testing/memory-bucket.js';
import { handleStorageRequest } from './storage-api.js';

const ACCOUNT_A = { accountId: 'acct-a' };
const ACCOUNT_B = { accountId: 'acct-b' };
const BASE = 'http://storage.renku.internal';

function call(env: Env, scope: { accountId: string }, method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}) {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const size = bytes?.length;
  return handleStorageRequest(env, scope, new Request(`${BASE}${path}`, {
    method,
    body,
    headers: { ...(size === undefined ? {} : { 'Content-Length': String(size) }), ...headers },
  }));
}

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

async function uploadSave(env: Env, saveId: string) {
  await call(env, ACCOUNT_A, 'PUT', `/projects/film/saves/${saveId}/database`, 'db');
  await call(env, ACCOUNT_A, 'PUT', `/projects/film/saves/${saveId}/file-list`, 'list');
}

function record(env: Env, saveId: string, expectedLatest: string | null) {
  return call(env, ACCOUNT_A, 'POST', `/projects/film/saves/${saveId}/record`, JSON.stringify({ expectedLatest, projectFolder: 'Film', fileCount: 1, totalBytes: 2 }), { 'Content-Type': 'application/json' });
}

describe('internal storage API', () => {
  it('stores a file once by its hash and refuses content that does not match the hash', async () => {
    const { env } = memoryEnv();
    const hash = hashOf('frame');
    expect((await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}`, 'frame')).status).toBe(201);
    expect(await (await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}`, 'frame')).json()).toEqual({ stored: 'existing' });
    const wrong = await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hashOf('other')}`, 'frame');
    expect(wrong.status).toBe(422);
    expect(((await wrong.json()) as { error: { code: string } }).error.code).toBe('FRONT_DOOR_STORAGE_PUT_REFUSED');
  });

  it('serves ranged reads of stored files', async () => {
    const { env } = memoryEnv();
    const hash = hashOf('0123456789');
    await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}`, '0123456789');
    const response = await call(env, ACCOUNT_A, 'GET', `/projects/film/stored-files/${hash}`, undefined, { Range: 'bytes=2-5' });
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 2-5/10');
    expect(await response.text()).toBe('2345');
  });

  it('assembles multipart uploads', async () => {
    const { env } = memoryEnv();
    const hash = hashOf('abcdef');
    const created = (await (await call(env, ACCOUNT_A, 'POST', `/projects/film/stored-files/${hash}/uploads`)).json()) as { uploadId: string };
    const first = await (await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}/uploads/${created.uploadId}/parts/1`, 'abc')).json();
    const second = await (await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}/uploads/${created.uploadId}/parts/2`, 'def')).json();
    expect((await call(env, ACCOUNT_A, 'POST', `/projects/film/stored-files/${hash}/uploads/${created.uploadId}/complete`, JSON.stringify({ parts: [first, second] }))).status).toBe(201);
    expect(await (await call(env, ACCOUNT_A, 'GET', `/projects/film/stored-files/${hash}`)).text()).toBe('abcdef');
  });

  it('records a save only when every piece is uploaded and latest is unchanged', async () => {
    const { env } = memoryEnv();
    expect((await record(env, '20261110T220000000Z', null)).status).toBe(409);
    await uploadSave(env, '20261110T220000000Z');
    expect((await record(env, '20261110T220000000Z', null)).status).toBe(201);

    await uploadSave(env, '20261110T220200000Z');
    await uploadSave(env, '20261110T220201000Z');
    const winner = await record(env, '20261110T220200000Z', '20261110T220000000Z');
    const loser = await record(env, '20261110T220201000Z', '20261110T220000000Z');
    expect(winner.status).toBe(201);
    expect(loser.status).toBe(409);
    expect(((await loser.json()) as { error: { code: string } }).error.code).toBe('FRONT_DOOR_SAVE_LATEST_CHANGED');
    const latest = (await (await call(env, ACCOUNT_A, 'GET', '/projects/film/saves/latest')).json()) as { latest: { saveId: string } };
    expect(latest.latest.saveId).toBe('20261110T220200000Z');
    const saves = (await (await call(env, ACCOUNT_A, 'GET', '/projects/film/saves')).json()) as { saves: { saveId: string }[] };
    expect(saves.saves.map((save) => save.saveId)).toEqual(['20261110T220200000Z', '20261110T220000000Z']);
  });

  it('keeps each account inside its own prefix', async () => {
    const { env, bucket } = memoryEnv();
    const hash = hashOf('private');
    await call(env, ACCOUNT_A, 'PUT', `/projects/film/stored-files/${hash}`, 'private');
    expect((await call(env, ACCOUNT_B, 'GET', `/projects/film/stored-files/${hash}`)).status).toBe(404);
    expect((await call(env, ACCOUNT_B, 'GET', '/projects/..%2F..%2Facct-a/saves')).status).toBe(400);
    expect((await call(env, ACCOUNT_B, 'PUT', '/projects/film/temporary-files/..%2F..%2Fx', 'x')).status).toBe(400);
    expect([...bucket.objects.keys()].every((key) => key.startsWith('accounts/acct-a/'))).toBe(true);
  });

  it('refuses writes past the storage quota and gives room back on delete', async () => {
    const { env, usage } = memoryEnv({ quotaBytes: 10 });
    expect((await call(env, ACCOUNT_A, 'PUT', '/projects/film/temporary-files/a.txt', '12345678')).status).toBe(201);
    const over = await call(env, ACCOUNT_A, 'PUT', '/projects/film/temporary-files/b.txt', '12345');
    expect(over.status).toBe(507);
    expect(((await over.json()) as { error: { code: string } }).error.code).toBe('FRONT_DOOR_STORAGE_QUOTA_REACHED');
    expect((await call(env, ACCOUNT_A, 'DELETE', '/projects/film/temporary-files/a.txt')).status).toBe(204);
    expect(usage.get('acct-a')).toBe(0);
  });

  it('lists temporary files across pages and answers only its own host', async () => {
    const { env } = memoryEnv();
    for (const name of ['a', 'b', 'c']) {
      await call(env, ACCOUNT_A, 'PUT', `/projects/film/temporary-files/renders/${name}.png`, name);
    }
    const listed = (await (await call(env, ACCOUNT_A, 'GET', '/projects/film/temporary-files')).json()) as { files: { path: string }[] };
    expect(listed.files.map((file) => file.path)).toEqual(['renders/a.png', 'renders/b.png', 'renders/c.png']);
    const elsewhere = await handleStorageRequest(env, ACCOUNT_A, new Request('http://example.com/projects'));
    expect(elsewhere.status).toBe(400);
  });
});
