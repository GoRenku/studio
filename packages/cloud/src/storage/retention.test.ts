import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { memoryEnv } from '../testing/memory-bucket.js';
import { goBackToSave, listProjectSaves } from './history.js';
import { applyRetention, savesToKeep } from './retention.js';
import type { SaveRecord } from './saves.js';
import { handleStorageRequest } from './storage-api.js';
import { holdStoredFile } from './stored-files.js';

const HOUR = 3_600_000;
const now = Date.UTC(2026, 10, 11, 12, 0, 0);
const scope = { accountId: 'acct-a' };

function save(saveId: string, ageMs: number): SaveRecord {
  return { saveId, projectId: 'film', projectFolder: 'Film', createdAt: new Date(now - ageMs).toISOString(), fileCount: 1, totalBytes: 1 };
}

describe('which saves are kept', () => {
  it('keeps every save for 48 hours, then each hour\'s last for 30 days, and always latest', () => {
    const saves = [
      save('20261111T110000000Z', 1 * HOUR),
      save('20261109T100500000Z', 50 * HOUR - 5 * 60_000),
      save('20261109T103000000Z', 50 * HOUR - 30 * 60_000),
      save('20261010T090000000Z', 32 * 24 * HOUR),
      save('20261001T090000000Z', 41 * 24 * HOUR),
    ];
    const keep = savesToKeep(saves, '20261001T090000000Z', now);
    expect([...keep].sort()).toEqual(['20261001T090000000Z', '20261109T103000000Z', '20261111T110000000Z']);
  });
});

describe('retention pass', () => {
  it('deletes dropped saves, stored files no kept save lists, and old temporary files', async () => {
    const { env, bucket } = memoryEnv();
    const call = (method: string, path: string, body?: string | Buffer) => handleStorageRequest(env, scope, new Request(`http://storage.renku.internal${path}`, { method, body, headers: body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(body)) } }));
    const kept = 'kept content';
    const orphan = 'nobody lists this';
    const keptHash = createHash('sha256').update(kept).digest('hex');
    const orphanHash = createHash('sha256').update(orphan).digest('hex');
    await call('PUT', `/projects/film/stored-files/${keptHash}`, kept);
    await call('PUT', `/projects/film/stored-files/${orphanHash}`, orphan);
    for (const saveId of ['20261001T090000000Z', '20261111T110000000Z']) {
      await call('PUT', `/projects/film/saves/${saveId}/database`, 'db');
      await call('PUT', `/projects/film/saves/${saveId}/file-list`, gzipSync(JSON.stringify({ files: saveId.startsWith('20261111') ? [{ hash: keptHash }] : [{ hash: orphanHash }] })));
    }
    await call('POST', '/projects/film/saves/20261001T090000000Z/record', JSON.stringify({ expectedLatest: null, projectFolder: 'Film', fileCount: 1, totalBytes: 1 }));
    await call('POST', '/projects/film/saves/20261111T110000000Z/record', JSON.stringify({ expectedLatest: '20261001T090000000Z', projectFolder: 'Film', fileCount: 1, totalBytes: 1 }));
    await call('PUT', '/projects/film/temporary-files/scratch/old.txt', 'old');
    await call('PUT', '/projects/film/temporary-files/scratch/new.txt', 'new');
    // Age the objects: the first save, the orphan and one temporary file are old.
    const age = (keyPart: string, ms: number) => {
      for (const object of bucket.objects.values()) {
        if (object.key.includes(keyPart)) {
          object.uploaded = new Date(now - ms);
          if (object.customMetadata.record) {
            object.customMetadata.record = JSON.stringify({ ...JSON.parse(object.customMetadata.record), createdAt: new Date(now - ms).toISOString() });
          }
          if (object.customMetadata.modifiedAt) object.customMetadata.modifiedAt = new Date(now - ms).toISOString();
        }
      }
    };
    age('20261001T090000000Z', 41 * 24 * HOUR);
    age(orphanHash, 41 * 24 * HOUR);
    age('scratch/old.txt', 8 * 24 * HOUR);
    age('20261111T110000000Z', HOUR);

    const report = await applyRetention(env, scope, now);
    expect(report).toMatchObject({ savesDeleted: 1, storedFilesDeleted: 1, temporaryFilesDeleted: 1 });
    const keys = [...bucket.objects.keys()];
    expect(keys.some((key) => key.includes(orphanHash))).toBe(false);
    expect(keys.some((key) => key.includes(keptHash))).toBe(true);
    expect(keys.some((key) => key.includes('scratch/new.txt'))).toBe(true);
    const [history] = await listProjectSaves(env, scope);
    expect(history?.saves.map((kept) => kept.saveId)).toEqual(['20261111T110000000Z']);
  });

  it('keeps an unreferenced stored file while a link to it is valid, then lets it go', async () => {
    const { env, bucket } = memoryEnv();
    const linked = 'a provider fetches this a day later';
    const hash = createHash('sha256').update(linked).digest('hex');
    const key = `accounts/acct-a/projects/film/stored-files/${hash}`;
    await bucket.put(key, linked);
    bucket.objects.get(key)!.uploaded = new Date(now - 30 * HOUR);
    await holdStoredFile(env, scope, 'film', hash, new Date(now + 20 * HOUR).toISOString());

    expect(await applyRetention(env, scope, now)).toMatchObject({ storedFilesDeleted: 0 });
    expect(bucket.objects.has(key)).toBe(true);
    expect(await applyRetention(env, scope, now + 21 * HOUR)).toMatchObject({ storedFilesDeleted: 1 });
    expect([...bucket.objects.keys()].filter((candidate) => candidate.includes(hash))).toEqual([]);
  });

  it('removes upload placements with their unclaimed uploads', async () => {
    const { env, bucket } = memoryEnv();
    await bucket.put('accounts/acct-a/upload-placements/film/u1', '', { customMetadata: { folder: 'tmp/uploads', unpack: 'false' } });
    await bucket.put('accounts/acct-a/uploads/film/u1/still.png', 'png');
    for (const object of bucket.objects.values()) {
      object.uploaded = new Date(now - 8 * 24 * HOUR);
    }
    expect(await applyRetention(env, scope, now)).toMatchObject({ uploadsDeleted: 1 });
    expect([...bucket.objects.keys()]).toEqual([]);
  });

  it('J5: goes back to an earlier save and forward again', async () => {
    const { env } = memoryEnv();
    const call = (method: string, path: string, body?: string) => handleStorageRequest(env, scope, new Request(`http://storage.renku.internal${path}`, { method, body, headers: body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(body)) } }));
    let previous: string | null = null;
    for (const saveId of ['20261111T100000000Z', '20261111T110000000Z']) {
      await call('PUT', `/projects/film/saves/${saveId}/database`, 'db');
      await call('PUT', `/projects/film/saves/${saveId}/file-list`, 'list');
      await call('POST', `/projects/film/saves/${saveId}/record`, JSON.stringify({ expectedLatest: previous, projectFolder: 'Film', fileCount: 0, totalBytes: 0 }));
      previous = saveId;
    }
    await goBackToSave(env, scope, 'film', '20261111T100000000Z');
    expect((await listProjectSaves(env, scope))[0]?.latestSaveId).toBe('20261111T100000000Z');
    await goBackToSave(env, scope, 'film', '20261111T110000000Z');
    expect((await listProjectSaves(env, scope))[0]?.latestSaveId).toBe('20261111T110000000Z');
  });
});
