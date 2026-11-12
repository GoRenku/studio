import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveSkillFileReference } from './skill-file-reference.js';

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
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('skill file references', () => {
  it('K4: skill:<skill>/<path> resolves to the bundled file', async () => {
    await expect(resolveSkillFileReference('skill:acme-producer/references/models.json', skillsRoot))
      .resolves.toBe(path.join(skillsRoot, 'skills', 'acme-producer', 'references', 'models.json'));
  });

  it('returns a plain path exactly as given, with or without bundled skills', async () => {
    await expect(resolveSkillFileReference('relative/models.json', skillsRoot)).resolves.toBe('relative/models.json');
    await expect(resolveSkillFileReference('/absolute/models.json', undefined)).resolves.toBe('/absolute/models.json');
  });

  it('fails clearly when this Renku has no bundled skills', async () => {
    await expect(resolveSkillFileReference('skill:acme-producer/references/models.json', undefined))
      .rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_UNAVAILABLE' });
  });

  it('refuses every path that leaves the skill\'s folder, links included', async () => {
    await fs.symlink(path.join(root, 'outside.json'), path.join(skillsRoot, 'skills', 'acme-producer', 'references', 'linked.json'));
    for (const reference of [
      'skill:acme-producer/../other-skill/notes.md',
      'skill:acme-producer/../../../outside.json',
      `skill:acme-producer/${path.join(root, 'outside.json')}`,
      'skill:../outside.json',
      'skill:acme-producer/references/linked.json',
    ]) {
      await expect(resolveSkillFileReference(reference, skillsRoot), reference).rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_OUTSIDE_SKILL' });
    }
  });

  it('reports a missing skill, a missing file and a folder as not found, and a reference without a path as invalid', async () => {
    for (const reference of ['skill:absent-skill/references/models.json', 'skill:acme-producer/references/absent.json', 'skill:acme-producer/references']) {
      await expect(resolveSkillFileReference(reference, skillsRoot), reference).rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_NOT_FOUND' });
    }
    for (const reference of ['skill:', 'skill:acme-producer', 'skill:acme-producer/']) {
      await expect(resolveSkillFileReference(reference, skillsRoot), reference).rejects.toMatchObject({ code: 'CORE_SKILL_REFERENCE_INVALID' });
    }
  });
});
