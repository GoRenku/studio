import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import { describeProjectFileStoreContract } from '../testing/project-file-store-contract.js';
import { LocalProjectFileStore } from './local-project-file-store.js';

const folders: string[] = [];
const at = (text: string) => text as ProjectRelativePath;

function openLocalStore() {
  const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-project-file-store-'));
  folders.push(projectFolder);
  let inTransaction = false;
  const files = new LocalProjectFileStore({ projectFolder, inTransaction: () => inTransaction });
  return { projectFolder, files, setInTransaction: (open: boolean) => { inTransaction = open; } };
}

afterEach(() => {
  for (const folder of folders.splice(0)) { fs.rmSync(folder, { recursive: true, force: true }); }
});

describeProjectFileStoreContract('LocalProjectFileStore', async () => openLocalStore());

describe('LocalProjectFileStore on this computer', () => {
  it('refuses Project paths through a symbolic link, and listings that meet one', async () => {
    const { projectFolder, files } = openLocalStore();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-project-file-store-outside-'));
    folders.push(outside);
    fs.writeFileSync(path.join(outside, 'secret.md'), 'secret');
    fs.mkdirSync(path.join(projectFolder, 'cast'));
    fs.symlinkSync(outside, path.join(projectFolder, 'cast', 'linked'));
    await files.writeText(at('cast/real.md'), 'real');

    expect(() => files.exists(at('cast/linked/secret.md'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
    await expect(files.readText(at('cast/linked/secret.md'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_PATH_INVALID' });
    await expect(files.writeText(at('cast/linked/new.md'), 'x')).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_PATH_INVALID' });
    expect(() => files.list(at('cast'), { recursive: true })).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
    expect(files.list(at('cast'), { recursive: true, symbolicLinks: 'skip' }).map((entry) => entry.path)).toEqual(['cast/real.md']);
    files.remove(at('cast/real.md'), { recursive: false });
    expect(files.exists(at('cast/real.md'))).toBe(false);
  });

  it('delivers a file as its absolute path', async () => {
    const { projectFolder, files } = openLocalStore();
    await files.writeText(at('covers/cover.png'), 'png');
    expect(files.deliver(at('covers/cover.png'))).toEqual({ kind: 'localFile', absolutePath: path.join(projectFolder, 'covers', 'cover.png') });
  });

  it('brings a file in from outside the Project to a free Project path', async () => {
    const { files, setInTransaction } = openLocalStore();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-project-file-store-source-'));
    folders.push(outside);
    const source = path.join(outside, 'profile.png');
    fs.writeFileSync(source, 'profile');

    expect(await files.importExternal(source, at('cast/urban/profile.png'))).toMatchObject({ kind: 'file', size: 7 });
    expect(await files.readText(at('cast/urban/profile.png'))).toBe('profile');
    await expect(files.importExternal(source, at('cast/urban/profile.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_EXISTS' });
    await expect(files.importExternal('relative/profile.png', at('cast/other.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_EXTERNAL_SOURCE_INVALID' });
    await expect(files.importExternal(outside, at('cast/folder.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_EXTERNAL_SOURCE_INVALID' });
    await expect(files.importExternal(path.join(outside, 'missing.png'), at('cast/missing.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_EXTERNAL_SOURCE_INVALID' });
    setInTransaction(true);
    await expect(files.importExternal(source, at('cast/in-transaction.png'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION' });
  });

  it('keeps the permissions of a file it replaces', async () => {
    const { projectFolder, files } = openLocalStore();
    await files.writeText(at('tmp/review.json'), '{}');
    fs.chmodSync(path.join(projectFolder, 'tmp', 'review.json'), 0o600);
    await files.writeText(at('tmp/review.json'), '{"prompt":"new"}');
    expect(fs.statSync(path.join(projectFolder, 'tmp', 'review.json')).mode & 0o777).toBe(0o600);
  });

  it('leaves no partial files behind', async () => {
    const { projectFolder, files } = openLocalStore();
    await files.writeText(at('scenes/one.md'), 'one');
    expect(fs.readdirSync(path.join(projectFolder, 'scenes'))).toEqual(['one.md']);
  });
});
