import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ProjectRelativePath } from '../../client/index.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';

/**
 * Behavior every ProjectFileStore implementation shares. `openStore` gives an
 * empty Project; `setInTransaction` switches what the store sees as an open
 * database transaction.
 */
export function describeProjectFileStoreContract(
  name: string,
  openStore: () => Promise<{ files: ProjectFileStore; setInTransaction(open: boolean): void }>
): void {
  const at = (text: string) => text as ProjectRelativePath;

  describe(`${name}: ProjectFileStore contract`, () => {
    it('writes, reads and describes a file', async () => {
      const { files } = await openStore();
      const written = await files.writeText(at('cast/urban/notes.md'), 'Urban\n');
      expect(written).toMatchObject({ kind: 'file', size: 6 });
      expect(await files.readText(at('cast/urban/notes.md'))).toBe('Urban\n');
      expect(Buffer.from(await files.readBytes(at('cast/urban/notes.md'))).toString('utf8')).toBe('Urban\n');
      expect(files.exists(at('cast/urban/notes.md'))).toBe(true);
      expect(files.stat(at('cast/urban'))).toMatchObject({ kind: 'folder' });
      expect(files.stat(at('cast/missing.md'))).toBeNull();
      expect(files.fingerprint(at('cast/urban/notes.md'))).toBe(crypto.createHash('sha256').update('Urban\n').digest('hex'));
    });

    it('replaces a file whole and refuses to write over a folder', async () => {
      const { files } = await openStore();
      await files.writeText(at('scenes/one.md'), 'first');
      await files.writeText(at('scenes/one.md'), 'second');
      expect(await files.readText(at('scenes/one.md'))).toBe('second');
      await expect(files.writeText(at('scenes'), 'x')).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_NOT_A_FILE' });
    });

    it('lists folders, sorted, with or without descendants', async () => {
      const { files } = await openStore();
      await files.writeText(at('locations/b.md'), 'b');
      await files.writeText(at('locations/a.md'), 'a');
      await files.writeText(at('locations/nave/plan.md'), 'plan');
      expect(files.list(at('locations'), { recursive: false }).map((entry) => entry.path))
        .toEqual(['locations/a.md', 'locations/b.md', 'locations/nave']);
      expect(files.list(at('locations'), { recursive: true }).map((entry) => `${entry.kind}:${entry.path}`))
        .toEqual(['file:locations/a.md', 'file:locations/b.md', 'folder:locations/nave', 'file:locations/nave/plan.md']);
      expect(() => files.list(at('missing'), { recursive: false })).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_NOT_FOUND' }));
    });

    it('makes folders with their ancestors', async () => {
      const { files } = await openStore();
      files.makeFolder(at('storyboards/scene-1/renders'));
      expect(files.stat(at('storyboards/scene-1'))).toMatchObject({ kind: 'folder' });
      expect(files.list(at('storyboards/scene-1/renders'), { recursive: false })).toEqual([]);
    });

    it('moves and copies files and folders, never over an existing path', async () => {
      const { files } = await openStore();
      await files.writeText(at('props/lamp.md'), 'lamp');
      files.copy(at('props/lamp.md'), at('props/lamp-copy.md'));
      files.move(at('props/lamp.md'), at('archive/lamp.md'));
      expect(files.exists(at('props/lamp.md'))).toBe(false);
      expect(await files.readText(at('archive/lamp.md'))).toBe('lamp');
      expect(await files.readText(at('props/lamp-copy.md'))).toBe('lamp');
      files.copy(at('archive'), at('archive-copy'));
      expect(await files.readText(at('archive-copy/lamp.md'))).toBe('lamp');
      expect(() => files.copy(at('props/lamp-copy.md'), at('archive/lamp.md'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_EXISTS' }));
      expect(() => files.move(at('props/missing.md'), at('props/other.md'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_NOT_FOUND' }));
    });

    it('removes files and folders, and ignores paths that do not exist', async () => {
      const { files } = await openStore();
      await files.writeText(at('tmp/a/b.txt'), 'b');
      files.makeFolder(at('tmp/empty'));
      files.remove(at('tmp/empty'), { recursive: false });
      expect(files.exists(at('tmp/empty'))).toBe(false);
      expect(() => files.remove(at('tmp/a'), { recursive: false })).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_FOLDER_NOT_EMPTY' }));
      files.remove(at('tmp/a'), { recursive: true });
      expect(files.exists(at('tmp/a'))).toBe(false);
      files.remove(at('tmp/never'), { recursive: true });
    });

    it('refuses paths that are not normalized Project paths', async () => {
      const { files } = await openStore();
      for (const bad of ['../outside.md', '/absolute.md', 'cast//double.md', 'cast/./dot.md', '']) {
        expect(() => files.exists(at(bad))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_PATH_INVALID' }));
      }
    });

    it('refuses content operations inside a database transaction, but not metadata operations', async () => {
      const { files, setInTransaction } = await openStore();
      await files.writeText(at('screenplay/draft.md'), 'draft');
      setInTransaction(true);
      await expect(files.readText(at('screenplay/draft.md'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION' });
      await expect(files.writeText(at('screenplay/other.md'), 'x')).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION' });
      await expect(files.readBytes(at('screenplay/draft.md'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_CONTENT_IN_TRANSACTION' });
      expect(files.exists(at('screenplay/draft.md'))).toBe(true);
      files.copy(at('screenplay/draft.md'), at('screenplay/draft-copy.md'));
      expect(files.fingerprint(at('screenplay/draft-copy.md'))).toBe(files.fingerprint(at('screenplay/draft.md')));
      setInTransaction(false);
      expect(await files.readText(at('screenplay/draft-copy.md'))).toBe('draft');
    });

    it('answers that nothing exists under a path whose parent is a file', async () => {
      const { files } = await openStore();
      await files.writeText(at('screenplay'), 'a file, not a folder');
      expect(files.exists(at('screenplay/notes.md'))).toBe(false);
      expect(files.stat(at('screenplay/notes.md'))).toBeNull();
      files.remove(at('screenplay/notes.md'), { recursive: true });
    });

    it('reports a missing file to content reads', async () => {
      const { files } = await openStore();
      await expect(files.readText(at('nothing.md'))).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_NOT_FOUND' });
      expect(() => files.fingerprint(at('nothing.md'))).toThrow(expect.objectContaining({ code: 'CORE_PROJECT_FILE_NOT_FOUND' }));
    });
  });
}
