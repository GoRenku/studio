import type { ProjectRelativePath } from '@gorenku/studio-core/server';
import { describeProjectFileStoreContract } from '@gorenku/studio-core/testing/project-file-store-contract';
import { describe, expect, it } from 'vitest';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { CloudProjectFileStore } from './cloud-project-file-store.js';
import { createFileIndexTables } from './file-index-schema.js';

const at = (text: string) => text as ProjectRelativePath;

/** A memory bucket that records the name of every method called on it. */
function recordingBucket() {
  const bucket = new MemoryBucket();
  const calls: string[] = [];
  const recorded = new Proxy(bucket, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        calls.push(String(property));
        return (value as (...args: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { bucket, calls, r2: recorded as unknown as R2Bucket };
}

function openCloudStore() {
  const storage = sqliteDurableStorage();
  createFileIndexTables(storage);
  const { bucket, calls, r2 } = recordingBucket();
  let inTransaction = false;
  const files = new CloudProjectFileStore({ storage, bucket: r2, accountId: 'acct-a', projectId: 'project_nave', inTransaction: () => inTransaction });
  const releasedBlobs = () => storage.sql.exec<{ blob_key: string }>('SELECT blob_key FROM released_blob ORDER BY blob_key').toArray().map((row) => row.blob_key);
  const blobKey = (projectPath: string) => {
    const delivery = files.deliver(at(projectPath));
    return delivery.kind === 'storedObject' ? delivery.key : '';
  };
  return { storage, bucket, calls, files, releasedBlobs, blobKey, setInTransaction: (open: boolean) => { inTransaction = open; } };
}

describeProjectFileStoreContract('CloudProjectFileStore', async () => openCloudStore());

describe('CloudProjectFileStore in Durable Object SQLite and R2', () => {
  it('answers every metadata operation from the index, without a bucket call', async () => {
    const { files, calls } = openCloudStore();
    await files.writeText(at('cast/urban/notes.md'), 'notes');
    await files.writeText(at('cast/urban/profile.png'), 'png');
    calls.splice(0);

    expect(files.exists(at('cast/urban/notes.md'))).toBe(true);
    expect(files.stat(at('cast/urban'))).toMatchObject({ kind: 'folder' });
    files.list(at('cast'), { recursive: false });
    files.list(at('cast'), { recursive: true });
    files.makeFolder(at('locations/nave'));
    files.copy(at('cast/urban/notes.md'), at('cast/urban/notes-copy.md'));
    files.copy(at('cast'), at('cast-copy'));
    files.move(at('cast-copy'), at('archive/cast'));
    files.move(at('cast/urban/notes-copy.md'), at('cast/urban/notes-moved.md'));
    files.fingerprint(at('cast/urban/notes.md'));
    files.deliver(at('cast/urban/profile.png'));
    files.remove(at('archive'), { recursive: true });
    files.remove(at('cast/urban/notes-moved.md'), { recursive: false });

    expect(calls).toEqual([]);
  });

  it('writes each version to a new blob and releases the blob no row names any more', async () => {
    const { files, bucket, releasedBlobs, blobKey } = openCloudStore();
    await files.writeText(at('screenplay/draft.md'), 'first');
    const first = blobKey('screenplay/draft.md');
    expect(first).toMatch(/^accounts\/acct-a\/projects\/project_nave\/blobs\/[0-9a-f-]{36}$/);

    await files.writeText(at('screenplay/draft.md'), 'second');
    const second = blobKey('screenplay/draft.md');
    expect(second).not.toBe(first);
    expect(releasedBlobs()).toEqual([first]);
    expect(bucket.objects.has(first)).toBe(true);

    files.remove(at('screenplay'), { recursive: true });
    expect(releasedBlobs()).toEqual([first, second].sort());
  });

  it('lets copies name the same blob, released only once no copy is left', async () => {
    const { files, bucket, releasedBlobs, blobKey } = openCloudStore();
    await files.writeText(at('props/lamp.md'), 'lamp');
    files.copy(at('props/lamp.md'), at('props/lamp-copy.md'));
    expect(blobKey('props/lamp-copy.md')).toBe(blobKey('props/lamp.md'));
    expect(bucket.objects.size).toBe(1);

    const shared = blobKey('props/lamp.md');
    files.remove(at('props/lamp.md'), { recursive: false });
    expect(releasedBlobs()).toEqual([]);
    files.remove(at('props/lamp-copy.md'), { recursive: false });
    expect(releasedBlobs()).toEqual([shared]);
  });

  it('never releases the shared sample film\'s blobs', () => {
    const { files, storage, releasedBlobs } = openCloudStore();
    storage.sql.exec("INSERT INTO project_file (path, kind, size, modified_ms) VALUES ('cast', 'folder', 0, 0)");
    storage.sql.exec(
      "INSERT INTO project_file (path, kind, blob_key, sha256, size, modified_ms, content_type) VALUES ('cast/profile.png', 'file', 'sample-film/0.1.37/blobs/profile', ?, 3, 0, 'image/png')",
      'a'.repeat(64),
    );
    files.remove(at('cast'), { recursive: true });
    expect(releasedBlobs()).toEqual([]);
  });

  it('reports a file whose blob is missing', async () => {
    const { files, bucket, blobKey } = openCloudStore();
    await files.writeText(at('tmp/review.json'), '{}');
    bucket.objects.delete(blobKey('tmp/review.json'));
    await expect(files.readText(at('tmp/review.json'))).rejects.toMatchObject({ code: 'CLOUD_FILE_BLOB_MISSING' });
  });

  it('delivers a file as its stored object, typed by its name', async () => {
    const { files } = openCloudStore();
    await files.writeText(at('covers/cover.png'), 'png');
    expect(files.deliver(at('covers/cover.png'))).toEqual({
      kind: 'storedObject',
      key: expect.stringMatching(/^accounts\/acct-a\/projects\/project_nave\/blobs\//),
      sha256: files.fingerprint(at('covers/cover.png')),
      size: 3,
      contentType: 'image/png',
    });
    files.move(at('covers/cover.png'), at('covers/cover.jpg'));
    expect(files.deliver(at('covers/cover.jpg'))).toMatchObject({ contentType: 'image/jpeg' });
    files.copy(at('covers/cover.jpg'), at('covers/cover.webp'));
    expect(files.deliver(at('covers/cover.webp'))).toMatchObject({ contentType: 'image/webp' });
  });

  it('keeps a folder row for every parent of a file', async () => {
    const { files, storage } = openCloudStore();
    await files.writeText(at('storyboards/scene-1/renders/one.png'), 'png');
    expect(storage.sql.exec<{ path: string; kind: string }>('SELECT path, kind FROM project_file ORDER BY path').toArray()).toEqual([
      { path: 'storyboards', kind: 'folder' },
      { path: 'storyboards/scene-1', kind: 'folder' },
      { path: 'storyboards/scene-1/renders', kind: 'folder' },
      { path: 'storyboards/scene-1/renders/one.png', kind: 'file' },
    ]);
  });

  it('refuses what the index cannot hold', async () => {
    const { files } = openCloudStore();
    await files.writeText(at('screenplay/draft.md'), 'draft');
    await expect(files.importExternal('/Users/someone/profile.png', at('cast/profile.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_EXTERNAL_SOURCE_UNAVAILABLE' });
    expect(() => files.exists(at('screenplay/'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
    expect(() => files.remove(at('screenplay'), { recursive: false })).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_FOLDER_NOT_EMPTY' }));
    await expect(files.writeText(at('screenplay/draft.md/notes.md'), 'x')).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_PATH_INVALID' });
    expect(() => files.makeFolder(at('screenplay/draft.md'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_EXISTS' }));
    expect(() => files.move(at('screenplay'), at('screenplay/inner'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
    expect(() => files.copy(at('screenplay'), at('screenplay/inner'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
    expect(files.list(at('screenplay'), { recursive: true }).map((entry) => entry.path)).toEqual(['screenplay/draft.md']);
  });
});
