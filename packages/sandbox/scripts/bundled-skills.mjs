// The skills the sandbox image bundles for renku_guide and skill: references:
// the files committed under skills/ in the studio-skills repository, and
// SKILLS_RELEASE.json beside them, which records the commit they came from
// and its release tag when that commit is tagged. `renku info show` reads it.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const SKILLS_RELEASE_FILE_NAME = 'SKILLS_RELEASE.json';

/** Copies the committed skill files of `repository` into `output` and writes the release record. */
export function copyCommittedSkills(repository, output) {
  const files = git(repository, ['ls-files', 'skills']).split('\n').filter(Boolean);
  for (const file of files) {
    mkdirSync(path.dirname(path.join(output, file)), { recursive: true });
    cpSync(path.join(repository, file), path.join(output, file));
  }
  const release = { repository: 'studio-skills', commit: git(repository, ['rev-parse', 'HEAD']), tag: readReleaseTag(repository), files: files.length };
  writeFileSync(path.join(output, SKILLS_RELEASE_FILE_NAME), `${JSON.stringify(release, null, 2)}\n`);
  return release;
}

/** The release tag on HEAD, the highest version when several point at it; null when HEAD is not tagged. */
function readReleaseTag(repository) {
  return git(repository, ['tag', '--points-at', 'HEAD', '--sort=-version:refname']).split('\n').find(Boolean) ?? null;
}

function git(repository, args) {
  return execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
}
