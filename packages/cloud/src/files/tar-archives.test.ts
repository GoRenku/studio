import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { folderArchiveSize, folderArchiveStream, type FolderArchiveMember } from './folder-archive.js';
import { readTarEntries } from './tar-reader.js';

const LONG = `${'storyboards/'.repeat(9)}panel-with-a-long-name.png`;

async function archiveOf(files: Record<string, string>): Promise<Uint8Array> {
  const bucket = new MemoryBucket();
  const members: FolderArchiveMember[] = [{ kind: 'folder', path: 'empty', modifiedMs: 0 }];
  for (const [memberPath, text] of Object.entries(files)) {
    await bucket.put(`blobs/${memberPath}`, text);
    members.push({ kind: 'file', path: memberPath, modifiedMs: Date.parse('2026-11-14T10:00:00.000Z'), size: new TextEncoder().encode(text).length, blobKey: `blobs/${memberPath}` });
  }
  const bytes = new Uint8Array(await new Response(folderArchiveStream(bucket as unknown as R2Bucket, members)).arrayBuffer());
  expect(bytes.length).toBe(folderArchiveSize(members));
  return bytes;
}

describe('tar archives', () => {
  it('writes folder archives this computer\'s tar reads, with paths past ustar\'s name field, and reads them back', async () => {
    const files = { 'a.txt': 'alpha', [LONG]: 'long panel', 'é/ü.md': 'accents' };
    const bytes = await archiveOf(files);

    const work = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-tar-'));
    try {
      await fs.writeFile(path.join(work, 'folder.tar'), bytes);
      await fs.mkdir(path.join(work, 'out'));
      execFileSync('tar', ['-xf', path.join(work, 'folder.tar'), '-C', path.join(work, 'out')]);
      for (const [memberPath, text] of Object.entries(files)) {
        expect(await fs.readFile(path.join(work, 'out', memberPath), 'utf8')).toBe(text);
      }
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }

    const read: Record<string, string> = {};
    const folders: string[] = [];
    for await (const entry of readTarEntries(new Response(bytes).body!, 'folder.tar')) {
      if (entry.kind === 'file') read[entry.path] = await new Response(entry.body).text();
      if (entry.kind === 'folder') folders.push(entry.path);
    }
    expect(read).toEqual(files);
    expect(folders).toEqual(['empty']);
  });

  it('refuses an archive whose header is damaged', async () => {
    const bytes = await archiveOf({ 'a.txt': 'alpha' });
    // Misaligned by 100 bytes, no block is a header with a matching checksum.
    const reading = async () => {
      for await (const entry of readTarEntries(new Response(bytes.slice(100)).body!, 'broken.tar')) void entry;
    };
    await expect(reading()).rejects.toMatchObject({ code: 'CLOUD_UPLOAD_ARCHIVE_INVALID' });
  });
});
