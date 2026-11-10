// Assembles the Docker build folder for the sandbox image: the official Linux
// Node runtime, a production Linux deploy of @gorenku/studio-sandbox (which
// carries the renku CLI, Studio, Codex, Core and Engines), and the committed
// skills from the studio-skills repository for renku_guide. Run `pnpm build` first.
// Usage: assemble-image-context.mjs [--skills-repository <path>]  (default: ../studio-skills)
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_NODE_VERSION, CONTAINER_IMAGE_TARGET } from '../../../scripts/release/release-targets.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const target = CONTAINER_IMAGE_TARGET;
const contextRoot = path.join(repositoryRoot, 'release', 'sandbox-image');
const nodeCache = path.join(repositoryRoot, 'release', 'cache', `node-v${BUNDLED_NODE_VERSION}-${target.id}`);
const skillsRepository = readSkillsRepository(process.argv.slice(2));

rmSync(contextRoot, { recursive: true, force: true });
mkdirSync(contextRoot, { recursive: true });

copyNodeExecutable(resolveNodeRuntime(), path.join(contextRoot, 'node'));
deploySandboxPackage(path.join(contextRoot, 'app'));
keepOnlyTargetSqlitePrebuild(path.join(contextRoot, 'app', 'node_modules', '.pnpm'));
copyCommittedSkills(skillsRepository, path.join(contextRoot, 'skills'));
console.log(contextRoot);

function readSkillsRepository(args) {
  const index = args.indexOf('--skills-repository');
  const repository = path.resolve(index >= 0 ? args[index + 1] ?? '' : path.join(repositoryRoot, '..', 'studio-skills'));
  if (!existsSync(path.join(repository, 'skills'))) {
    throw new Error(`SANDBOX_IMAGE_SKILLS_MISSING No skills folder in ${repository}. Pass --skills-repository <path to studio-skills>.`);
  }
  return repository;
}

// Only files committed to the skills repository go into the image.
function copyCommittedSkills(repository, output) {
  const files = execFileSync('git', ['-C', repository, 'ls-files', 'skills'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const commit = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  for (const file of files) {
    mkdirSync(path.dirname(path.join(output, file)), { recursive: true });
    cpSync(path.join(repository, file), path.join(output, file));
  }
  writeFileSync(path.join(output, 'SKILLS_RELEASE.json'), `${JSON.stringify({ repository: 'studio-skills', commit, files: files.length }, null, 2)}\n`);
}

// The container needs only the node executable and its licence, not headers or npm.
function copyNodeExecutable(runtime, output) {
  mkdirSync(path.join(output, 'bin'), { recursive: true });
  cpSync(path.join(runtime, 'bin', 'node'), path.join(output, 'bin', 'node'));
  cpSync(path.join(runtime, 'LICENSE'), path.join(output, 'LICENSE'));
}

function resolveNodeRuntime() {
  if (!existsSync(nodeCache)) {
    const extracted = execFileSync(
      process.execPath,
      [path.join(repositoryRoot, 'scripts', 'release', 'download-node-runtime.mjs'), target.id, nodeCache],
      { cwd: repositoryRoot, encoding: 'utf8' }
    ).trim();
    if (!existsSync(path.join(extracted, 'bin', 'node'))) {
      throw new Error(`SANDBOX_IMAGE_NODE_MISSING The Linux Node runtime was not extracted: ${extracted}`);
    }
  }
  const extractedName = readdirSync(nodeCache).find((name) => name.startsWith(`node-v${BUNDLED_NODE_VERSION}-`) && !name.includes('.tar'));
  if (!extractedName) {
    throw new Error(`SANDBOX_IMAGE_NODE_MISSING No extracted Node runtime in ${nodeCache}. Delete it and retry.`);
  }
  return path.join(nodeCache, extractedName);
}

function deploySandboxPackage(output) {
  execFileSync(
    'pnpm',
    [
      '--config.inject-workspace-packages=true',
      `--config.os=${target.platform}`,
      `--config.cpu=${target.arch}`,
      `--config.libc=${target.libc}`,
      '--config.side-effects-cache=false',
      `--config.store-dir=${path.join(repositoryRoot, '.pnpm-store')}`,
      '--filter',
      '@gorenku/studio-sandbox',
      'deploy',
      '--prod',
      '--ignore-scripts',
      output,
    ],
    { cwd: repositoryRoot, stdio: 'inherit' }
  );
}

// better-sqlite3 ships every platform's prebuild inside one package.
function keepOnlyTargetSqlitePrebuild(virtualStore) {
  for (const entry of readdirSync(virtualStore).filter((name) => name.startsWith('better-sqlite3@'))) {
    const prebuilds = path.join(virtualStore, entry, 'node_modules', 'better-sqlite3', 'prebuilds');
    if (!existsSync(path.join(prebuilds, `${target.id}.node`))) {
      throw new Error(`SANDBOX_IMAGE_SQLITE_MISSING ${entry} has no ${target.id} prebuild.`);
    }
    for (const name of readdirSync(prebuilds).filter((file) => file.endsWith('.node') && file !== `${target.id}.node`)) {
      rmSync(path.join(prebuilds, name));
    }
  }
}
