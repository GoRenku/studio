import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listTarArchive, packTarArchive, unpackTarArchive } from './tar-archive.js';

let root: string;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-tar-')));
  await fs.mkdir(path.join(root, 'project', 'previs', 'sources', 'textures'), { recursive: true });
  await fs.writeFile(path.join(root, 'project', 'previs', 'sources', 'build_previs.py'), '# scene source\n');
  await fs.writeFile(path.join(root, 'project', 'previs', 'sources', 'textures', 'wall.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function readTree(folder: string): Promise<Record<string, string>> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
  const files: Record<string, string> = {};
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const absolute = path.join(entry.parentPath, entry.name);
    files[path.relative(folder, absolute)] = (await fs.readFile(absolute)).toString('base64');
  }
  return files;
}

describe('tar archives', () => {
  it('packs a folder\'s contents and unpacks them with their subfolders kept', async () => {
    const sources = path.join(root, 'project', 'previs', 'sources');
    const archive = path.join(root, 'sources.tar');
    await packTarArchive(archive, [{ root: sources, members: ['.'] }]);

    const members = await listTarArchive(archive);
    await unpackTarArchive(archive, path.join(root, 'unpacked'));

    expect(members.filter((member) => member.kind === 'file').map((member) => member.path).sort()).toEqual(['./build_previs.py', './textures/wall.png']);
    expect(members.filter((member) => member.kind === 'folder').length).toBeGreaterThan(0);
    expect(await readTree(path.join(root, 'unpacked'))).toEqual(await readTree(sources));
  });

  it('packs several sources into one archive in order, each from its own folder, whatever the member names', async () => {
    const copy = path.join(root, 'copy', '.renku');
    await fs.mkdir(copy, { recursive: true });
    await fs.writeFile(path.join(copy, 'project.sqlite'), 'consistent copy');
    await fs.writeFile(path.join(root, 'project', '-dash.txt'), 'dash');
    const archive = path.join(root, 'project.tar');
    await packTarArchive(archive, [
      { root: path.join(root, 'copy'), members: ['.renku/project.sqlite'] },
      { root: path.join(root, 'project'), members: ['previs/sources/build_previs.py', '-dash.txt'] },
      { root: path.join(root, 'project'), members: [] },
    ]);

    expect((await listTarArchive(archive)).map((member) => member.path)).toEqual(['./.renku/project.sqlite', './previs/sources/build_previs.py', './-dash.txt']);
    await unpackTarArchive(archive, path.join(root, 'unpacked'));
    expect(await fs.readFile(path.join(root, 'unpacked', '.renku', 'project.sqlite'), 'utf8')).toBe('consistent copy');
    expect(await fs.readdir(root)).not.toContain('project.tar.members');
  });

  it('unpacks a gzip archive', async () => {
    const archive = path.join(root, 'sources.tgz');
    execFileSync('tar', ['-czf', archive, '-C', path.join(root, 'project', 'previs'), 'sources']);

    await unpackTarArchive(archive, path.join(root, 'unpacked'));

    expect(await readTree(path.join(root, 'unpacked', 'sources'))).toEqual(await readTree(path.join(root, 'project', 'previs', 'sources')));
  });

  it('C4: refuses an archive with a link, a path outside it or an absolute path, naming each, and writes nothing', async () => {
    const sources = path.join(root, 'project', 'previs', 'sources');
    await fs.symlink('/etc/hosts', path.join(sources, 'hosts'));
    const archive = path.join(root, 'unsafe.tar');
    execFileSync('tar', ['-cf', archive, '-C', path.join(root, 'project', 'previs'), 'sources']);
    await fs.writeFile(path.join(root, 'project', 'outside.txt'), 'outside');
    execFileSync('tar', ['-rPf', archive, '-C', sources, '../../outside.txt']);
    execFileSync('tar', ['-rPf', archive, path.join(root, 'project', 'outside.txt')]);
    const destination = path.join(root, 'unpacked');

    const failure = await unpackTarArchive(archive, destination).catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'SANDBOX_UPLOAD_ARCHIVE_UNSAFE' });
    const named = (failure as { issues: { message: string }[] }).issues.map((issue) => issue.message);
    expect(named).toEqual(expect.arrayContaining([
      'sources/hosts is not a regular file or folder.',
      '../../outside.txt has a .. segment that reaches outside the archive.',
      `${path.join(root, 'project', 'outside.txt')} has an absolute path.`,
    ]));
    expect(await fs.stat(destination).catch(() => null)).toBeNull();
  });

  it('reports an archive tar cannot read', async () => {
    const archive = path.join(root, 'broken.tar');
    await fs.writeFile(archive, 'not an archive');

    await expect(listTarArchive(archive)).rejects.toMatchObject({ code: 'SANDBOX_ARCHIVE_TAR_FAILED' });
  });
});
