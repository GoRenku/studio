import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyCommittedSkills, SKILLS_RELEASE_FILE_NAME } from './bundled-skills.mjs';

describe('bundled skills', () => {
  let root;
  let repository;
  let output;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'renku-bundled-skills-'));
    repository = path.join(root, 'studio-skills');
    output = path.join(root, 'image', 'skills');
    mkdirSync(path.join(repository, 'skills', 'casting'), { recursive: true });
    writeFileSync(path.join(repository, 'skills', 'casting', 'SKILL.md'), '# Casting\n');
    git('init', '--quiet');
    git('add', 'skills');
    git('commit', '--quiet', '-m', 'skills');
    writeFileSync(path.join(repository, 'skills', 'casting', 'draft.md'), 'not committed\n');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('K2: records the commit and its release tag beside the committed skill files', () => {
    git('tag', '-a', 'v1.4.0', '-m', 'release: v1.4.0');

    copyCommittedSkills(repository, output);

    expect(readRelease()).toEqual({ repository: 'studio-skills', commit: git('rev-parse', 'HEAD'), tag: 'v1.4.0', files: 1 });
    expect(readFileSync(path.join(output, 'skills', 'casting', 'SKILL.md'), 'utf8')).toBe('# Casting\n');
    expect(existsSync(path.join(output, 'skills', 'casting', 'draft.md'))).toBe(false);
  });

  it('K2: records no tag when the bundled commit is not a release', () => {
    git('tag', '-a', 'v1.4.0', '-m', 'release: v1.4.0');
    writeFileSync(path.join(repository, 'skills', 'casting', 'SKILL.md'), '# Casting, revised\n');
    git('commit', '--quiet', '-am', 'revise');

    copyCommittedSkills(repository, output);

    expect(readRelease()).toMatchObject({ commit: git('rev-parse', 'HEAD'), tag: null });
  });

  function readRelease() {
    return JSON.parse(readFileSync(path.join(output, SKILLS_RELEASE_FILE_NAME), 'utf8'));
  }

  function git(...args) {
    return execFileSync('git', ['-C', repository, '-c', 'user.name=Renku Test', '-c', 'user.email=test@renku.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
  }
});
