import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRelativePath } from '../../../client/index.js';
import { LocalProjectFileStore } from '../../project-files/local-project-file-store.js';
import { readFdxSourceBytes, MAX_FDX_SOURCE_BYTES } from './source.js';

// Exercise real file reads; spies introduce an exporter write at the read boundary.
describe('FDX bounded file envelope', () => {
  afterEach(() => vi.restoreAllMocks());
  const exportPath = 'script.fdx' as ProjectRelativePath;
  function source() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-fdx-envelope-'));
    const file = path.join(directory, exportPath);
    fs.writeFileSync(file, '<FinalDraft/>');
    return { file, files: new LocalProjectFileStore({ projectFolder: directory, inTransaction: () => false }) };
  }

  it('enforces the byte cap when an export grows after stat', async () => {
    const { file, files } = source();
    const read = files.readBytes.bind(files);
    vi.spyOn(files, 'readBytes').mockImplementation(async (projectPath) => {
      fs.truncateSync(file, MAX_FDX_SOURCE_BYTES + 2000);
      return read(projectPath);
    });
    await expect(readFdxSourceBytes(files, exportPath)).rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_TOO_LARGE' });
  });

  it('rejects a same-size edit during a read', async () => {
    const { file, files } = source();
    const read = files.readBytes.bind(files);
    vi.spyOn(files, 'readBytes').mockImplementation(async (projectPath) => {
      const bytes = await read(projectPath);
      fs.writeFileSync(file, '<OtherDraft/>');
      fs.utimesSync(file, new Date(), new Date('2099-01-01'));
      return bytes;
    });
    await expect(readFdxSourceBytes(files, exportPath)).rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_CHANGED' });
  });

  it('reports inaccessible files distinctly from absence', async () => {
    const { file, files } = source();
    fs.chmodSync(file, 0);
    try {
      await expect(readFdxSourceBytes(files, exportPath)).rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_UNREADABLE' });
    } finally {
      fs.chmodSync(file, 0o600);
    }
    await expect(readFdxSourceBytes(files, 'script.fdx.missing' as ProjectRelativePath))
      .rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_NOT_FOUND' });
  });
});
