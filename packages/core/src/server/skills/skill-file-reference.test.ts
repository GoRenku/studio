import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSkillFileLocation } from './skill-file-reference.js';
import { readBoundedSkillFile } from './skill-files.js';

let root: string;
let skillsRoot: string;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skill-reference-')));
  skillsRoot = path.join(root, 'bundled');
  await fs.mkdir(path.join(skillsRoot, 'skills', 'acme-producer', 'references'), { recursive: true });
  await fs.mkdir(path.join(skillsRoot, 'skills', 'other-skill'), { recursive: true });
  await fs.writeFile(path.join(skillsRoot, 'skills', 'acme-producer', 'references', 'models.json'), '{}');
  await fs.writeFile(path.join(skillsRoot, 'skills', 'other-skill', 'notes.md'), 'notes');
  await fs.writeFile(path.join(root, 'outside.json'), '{}');
  vi.stubEnv('RENKU_SKILLS_ROOT', skillsRoot);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

describe('skill file references', () => {
  it('K4: skill:<skill>/<path> reads the file of the Skills that ship with Renku', async () => {
    expect(readSkillFileLocation('skill:acme-producer/references/models.json'))
      .toEqual({ kind: 'shipped', reference: 'skill:acme-producer/references/models.json', skillsPath: 'skills/acme-producer/references/models.json' });
    await expect(readBoundedSkillFile('skill:acme-producer/references/models.json', 64))
      .resolves.toEqual({ kind: 'file', location: 'skill:acme-producer/references/models.json', text: '{}' });
    await expect(readBoundedSkillFile('skill:acme-producer/references/models.json', 1))
      .resolves.toEqual({ kind: 'tooLarge', location: 'skill:acme-producer/references/models.json' });
  });

  it('takes any other value as the path of an installed Skill\'s file, with or without shipped Skills', async () => {
    expect(readSkillFileLocation('relative/models.json')).toEqual({ kind: 'installed', filePath: 'relative/models.json' });
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    await expect(readBoundedSkillFile(path.join(root, 'outside.json'), 64))
      .resolves.toEqual({ kind: 'file', location: path.join(root, 'outside.json'), text: '{}' });
  });

  it('fails clearly when this Renku ships no Skills', async () => {
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    await expect(readBoundedSkillFile('skill:acme-producer/references/models.json', 64))
      .rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_UNAVAILABLE' });
  });

  it('refuses every path that leaves the skill\'s folder, and a link out of the shipped Skills', async () => {
    for (const reference of [
      'skill:acme-producer/../other-skill/notes.md',
      'skill:acme-producer/../../../outside.json',
      `skill:acme-producer/${path.join(root, 'outside.json')}`,
      'skill:../outside.json',
      'skill:acme-producer/.',
    ]) {
      expect(() => readSkillFileLocation(reference), reference).toThrow(expect.objectContaining({ code: 'CORE_SKILL_REFERENCE_OUTSIDE_SKILL' }));
    }
    await fs.symlink(path.join(root, 'outside.json'), path.join(skillsRoot, 'skills', 'acme-producer', 'references', 'linked.json'));
    await expect(readBoundedSkillFile('skill:acme-producer/references/linked.json', 64)).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILE_PATH_INVALID' });
  });

  it('reports a missing skill, a missing file and a folder as not found, and a reference without a path as invalid', async () => {
    for (const reference of ['skill:absent-skill/references/models.json', 'skill:acme-producer/references/absent.json', 'skill:acme-producer/references']) {
      await expect(readBoundedSkillFile(reference, 64), reference).rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_NOT_FOUND' });
    }
    for (const reference of ['skill:', 'skill:acme-producer', 'skill:acme-producer/']) {
      expect(() => readSkillFileLocation(reference), reference).toThrow(expect.objectContaining({ code: 'CORE_SKILL_REFERENCE_INVALID' }));
    }
  });
});
