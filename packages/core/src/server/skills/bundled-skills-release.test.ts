import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBundledSkillsRelease, readBundledSkillsRelease } from './bundled-skills-release.js';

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
  it('K2: reads the bundled skills commit, its release tag, and the latest and required releases', async () => {
    await writeRelease(JSON.stringify({ repository: 'studio-skills', commit: 'abc123', tag: 'v1.4.0', latestRelease: 'v1.4.0', requiredRelease: 'v1.2.0', files: 12 }));

    await expect(readBundledSkillsRelease()).resolves.toEqual({ commit: 'abc123', tag: 'v1.4.0', latestRelease: 'v1.4.0', requiredRelease: 'v1.2.0' });
  });

  it('K2: reads an untagged commit with no tag, after its latest release, with none required', async () => {
    await writeRelease(JSON.stringify({ repository: 'studio-skills', commit: 'abc123', tag: null, latestRelease: 'v1.4.0', requiredRelease: null, files: 12 }));

    await expect(readBundledSkillsRelease()).resolves.toEqual({ commit: 'abc123', tag: null, latestRelease: 'v1.4.0', requiredRelease: null });
  });

  it('reads a commit with no release at all', () => {
    expect(parseBundledSkillsRelease(JSON.stringify({ commit: 'abc123', tag: null, latestRelease: null, requiredRelease: null }), 'SKILLS_RELEASE.json'))
      .toEqual({ commit: 'abc123', tag: null, latestRelease: null, requiredRelease: null });
  });

  it('refuses releases that are not vX.Y.Z tags, a missing release field, and a required release without a latest one', () => {
    const fieldPaths = (record: Record<string, unknown>) => {
      try {
        parseBundledSkillsRelease(JSON.stringify({ commit: 'abc123', tag: null, ...record }), 'SKILLS_RELEASE.json');
      } catch (error) {
        return (error as { code: string; issues: { location: { path: string[] } }[] }).issues.map((found) => found.location.path);
      }
      return [];
    };
    expect(fieldPaths({ latestRelease: '1.4.0', requiredRelease: 'v1.4' })).toEqual([['latestRelease'], ['requiredRelease']]);
    expect(fieldPaths({ requiredRelease: null })).toEqual([['latestRelease']]);
    expect(fieldPaths({ latestRelease: null })).toEqual([['requiredRelease']]);
    expect(fieldPaths({ latestRelease: null, requiredRelease: 'v1.2.0' })).toEqual([['requiredRelease']]);
  });

  it('has nothing to read when this Renku bundles no skills', async () => {
    vi.stubEnv('RENKU_SKILLS_ROOT', undefined);
    await expect(readBundledSkillsRelease()).resolves.toBeNull();
  });

  it('fails clearly when bundled skills have no release record', async () => {
    await expect(readBundledSkillsRelease()).rejects.toMatchObject({ code: 'CORE_SKILLS_RELEASE_INVALID' });
  });

  it('reports every invalid field of the release record together', async () => {
    await writeRelease(JSON.stringify({ commit: '', tag: 7, latestRelease: 'latest', requiredRelease: 3 }));

    await expect(readBundledSkillsRelease()).rejects.toMatchObject({
      code: 'CORE_SKILLS_RELEASE_INVALID',
      issues: [
        expect.objectContaining({ location: expect.objectContaining({ path: ['commit'] }) }),
        expect.objectContaining({ location: expect.objectContaining({ path: ['tag'] }) }),
        expect.objectContaining({ location: expect.objectContaining({ path: ['latestRelease'] }) }),
        expect.objectContaining({ location: expect.objectContaining({ path: ['requiredRelease'] }) }),
      ],
    });
  });

  it('fails clearly when the release record is not a JSON object', async () => {
    await writeRelease('not json');

    await expect(readBundledSkillsRelease()).rejects.toMatchObject({ code: 'CORE_SKILLS_RELEASE_INVALID' });
  });
});
