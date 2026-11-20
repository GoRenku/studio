import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const generator = fileURLToPath(new URL('./generate-product-files.mjs', import.meta.url).href);
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function git(repository: string, args: string[]): void {
  const result = spawnSync('git', ['-C', repository, ...args], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
}

/** A studio-skills repository released as v0.1.0, then a commit holding `requiredFile` (none when undefined). */
function skillsRepository(requiredFile: string | undefined): string {
  const repository = mkdtempSync(path.join(os.tmpdir(), 'renku-skills-bundle-'));
  folders.push(repository);
  git(repository, ['init', '-q', '-b', 'main']);
  git(repository, ['config', 'user.email', 'bundle-test@gorenku.com']);
  git(repository, ['config', 'user.name', 'Bundle Test']);
  mkdirSync(path.join(repository, 'skills', 'acme-producer'), { recursive: true });
  writeFileSync(path.join(repository, 'skills', 'acme-producer', 'SKILL.md'), '# Acme producer\n');
  git(repository, ['add', '.']);
  git(repository, ['commit', '-q', '-m', 'release: v0.1.0']);
  git(repository, ['tag', '-a', 'v0.1.0', '-m', 'release: v0.1.0']);
  if (requiredFile !== undefined) {
    writeFileSync(path.join(repository, 'cloud-plugin-required-release.json'), requiredFile);
    git(repository, ['add', '.']);
    git(repository, ['commit', '-q', '-m', 'required release']);
  }
  return repository;
}

function generate(repository: string): { status: number | null; stderr: string } {
  const result = spawnSync(process.execPath, [generator], { encoding: 'utf8', env: { ...process.env, RENKU_SKILLS_REPOSITORY: repository } });
  return { status: result.status, stderr: result.stderr };
}

describe('the bundle\'s required release', () => {
  // Each case fails while reading studio-skills, before the generator writes anything.
  it('fails the bundle when studio-skills has no required-release file', () => {
    const result = generate(skillsRepository(undefined));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID');
  });

  it('fails the bundle when the required release is not a vX.Y.Z tag', () => {
    const result = generate(skillsRepository(JSON.stringify({ requiredRelease: '0.1.0' })));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID.*must name a vX\.Y\.Z release tag/);
  });

  it('fails the bundle when the required release is not a release merged into the bundled commit', () => {
    const result = generate(skillsRepository(JSON.stringify({ requiredRelease: 'v0.2.0' })));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/CLOUD_PRODUCT_FILES_REQUIRED_RELEASE_INVALID.*requires v0\.2\.0.*latest release: v0\.1\.0/);
  });
});
