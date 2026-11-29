import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeProductFileSourceContract, type ProductFileContents } from '../testing/product-file-source-contract.js';
import { LocalProductFileSource } from './local-product-file-source.js';

let root: string;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-product-files-')));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

async function writeArea(folder: string, files: Record<string, string>): Promise<string> {
  for (const [filePath, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(folder, filePath)), { recursive: true });
    await fs.writeFile(path.join(folder, filePath), text);
  }
  return folder;
}

async function openLocalSource(contents: ProductFileContents): Promise<LocalProductFileSource> {
  return new LocalProductFileSource({
    visualLanguageCatalog: await writeArea(path.join(root, 'catalog'), contents.visualLanguageCatalog),
    skills: await writeArea(path.join(root, 'skills-copy'), contents.skills),
  });
}

describeProductFileSourceContract('LocalProductFileSource', openLocalSource);

describe('the files that ship with Renku, on this computer', () => {
  it('reads the visual-language catalog packaged with Core', async () => {
    const source = new LocalProductFileSource();
    const files = await source.listFiles('visualLanguageCatalog');
    expect(files).toContain('camera/locked-off-tripod/explanation.md');
    await expect(source.readText('visualLanguageCatalog', 'camera/locked-off-tripod/explanation.md')).resolves.toContain('id: camera.locked-off-tripod');
  });

  it('ships Skills only where RENKU_SKILLS_ROOT names a copy of them, read at each use', async () => {
    const source = new LocalProductFileSource();
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    expect(source.ships('skills')).toBe(false);
    await expect(source.readText('skills', 'SKILLS_RELEASE.json')).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILES_UNAVAILABLE' });

    vi.stubEnv('RENKU_SKILLS_ROOT', await writeArea(path.join(root, 'bundled'), { 'SKILLS_RELEASE.json': '{}' }));
    expect(source.ships('skills')).toBe(true);
    await expect(source.readText('skills', 'SKILLS_RELEASE.json')).resolves.toBe('{}');
    expect(source.location('skills', 'SKILLS_RELEASE.json')).toBe(path.join(root, 'bundled', 'SKILLS_RELEASE.json'));
  });

  it('reports an area whose folder is missing as an installation that needs repair', async () => {
    const source = new LocalProductFileSource({ visualLanguageCatalog: path.join(root, 'absent') });
    await expect(source.listFiles('visualLanguageCatalog')).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILES_MISSING' });
    await expect(source.readText('visualLanguageCatalog', 'camera/explanation.md')).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILES_MISSING' });
  });

  it('refuses a path through a symbolic link and leaves links out of listings, while the area\'s own folder may be a link', async () => {
    const skills = await writeArea(path.join(root, 'skills-copy'), { 'skills/acme-producer/SKILL.md': '# Acme\n' });
    await writeArea(path.join(root, 'outside'), { 'secret.json': '{}' });
    await fs.symlink(path.join(root, 'outside', 'secret.json'), path.join(skills, 'skills', 'acme-producer', 'linked.json'));
    await fs.symlink(path.join(root, 'outside'), path.join(skills, 'skills', 'linked-skill'));
    await fs.symlink(skills, path.join(root, 'skills-link'));
    const source = new LocalProductFileSource({ skills: path.join(root, 'skills-link') });

    await expect(source.listFiles('skills')).resolves.toEqual(['skills/acme-producer/SKILL.md']);
    await expect(source.readText('skills', 'skills/acme-producer/SKILL.md')).resolves.toBe('# Acme\n');
    await expect(source.readText('skills', 'skills/acme-producer/linked.json')).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILE_PATH_INVALID' });
    await expect(source.readText('skills', 'skills/linked-skill/secret.json')).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILE_PATH_INVALID' });
  });

  it('reads a file of a Skill installed on this computer at its real path, within a size bound', async () => {
    const installed = await writeArea(path.join(root, 'installed'), { 'references/models.json': '{"routes":[]}', 'references/large.json': ' '.repeat(65) });
    await fs.mkdir(path.join(installed, 'references', 'folder'));
    await fs.symlink(installed, path.join(root, 'installed-link'));
    const source = new LocalProductFileSource();

    await expect(source.readInstalledSkillFile(path.join(root, 'installed-link', 'references', 'models.json'), 64))
      .resolves.toEqual({ kind: 'file', realPath: path.join(installed, 'references', 'models.json'), text: '{"routes":[]}' });
    await expect(source.readInstalledSkillFile(path.join(installed, 'references', 'large.json'), 64))
      .resolves.toEqual({ kind: 'tooLarge', realPath: path.join(installed, 'references', 'large.json') });
    await expect(source.readInstalledSkillFile(path.join(installed, 'references', 'folder'), 64))
      .resolves.toEqual({ kind: 'notAFile', realPath: path.join(installed, 'references', 'folder') });
    await expect(source.readInstalledSkillFile(path.join(installed, 'references', 'absent.json'), 64)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
