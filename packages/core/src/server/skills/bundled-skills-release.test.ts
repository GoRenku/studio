import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBundledSkillsRelease } from './bundled-skills-release.js';

let skillsRoot: string;

beforeEach(async () => {
  skillsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bundled-skills-release-'));
  vi.stubEnv('RENKU_SKILLS_ROOT', skillsRoot);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(skillsRoot, { recursive: true, force: true });
});

async function writeRelease(text: string): Promise<void> {
  await fs.writeFile(path.join(skillsRoot, 'SKILLS_RELEASE.json'), text);
}

describe('bundled skills release', () => {
  it('K2: reads the bundled skills commit and release tag', async () => {
    await writeRelease(JSON.stringify({ repository: 'studio-skills', commit: 'abc123', tag: 'v1.4.0', files: 12 }));

    await expect(readBundledSkillsRelease()).resolves.toEqual({ commit: 'abc123', tag: 'v1.4.0' });
  });

  it('K2: reads an untagged commit with no tag', async () => {
    await writeRelease(JSON.stringify({ repository: 'studio-skills', commit: 'abc123', tag: null, files: 12 }));

    await expect(readBundledSkillsRelease()).resolves.toEqual({ commit: 'abc123', tag: null });
  });

  it('has nothing to read when this Renku bundles no skills', async () => {
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    await expect(readBundledSkillsRelease()).resolves.toBeNull();
  });

  it('fails clearly when bundled skills have no release record', async () => {
    await expect(readBundledSkillsRelease()).rejects.toMatchObject({ code: 'CORE_SKILLS_RELEASE_INVALID' });
  });

  it('reports every invalid field of the release record together', async () => {
    await writeRelease(JSON.stringify({ commit: '', tag: 7 }));

    await expect(readBundledSkillsRelease()).rejects.toMatchObject({
      code: 'CORE_SKILLS_RELEASE_INVALID',
      issues: [
        expect.objectContaining({ location: expect.objectContaining({ path: ['commit'] }) }),
        expect.objectContaining({ location: expect.objectContaining({ path: ['tag'] }) }),
      ],
    });
  });

  it('fails clearly when the release record is not a JSON object', async () => {
    await writeRelease('not json');

    await expect(readBundledSkillsRelease()).rejects.toMatchObject({ code: 'CORE_SKILLS_RELEASE_INVALID' });
  });
});
