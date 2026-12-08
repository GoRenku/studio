import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BUNDLED_NODE_VERSION,
  isHostReleaseTarget,
  requireReleaseTarget,
  targetNodeExecutable,
} from './release-targets.mjs';

export async function verifyProduct(productRoot) {
  const { release, target, nodeExecutable } = verifyProductStructure(productRoot);
  if (!isHostReleaseTarget(target)) {
    throw new Error(
      `RELEASE025 Runtime verification for ${target.id} requires a ${target.id} host.`
    );
  }
  const cliEntry = path.join(productRoot, 'app', 'dist', 'cli.js');
  const testHome = mkdtempSync(path.join(os.tmpdir(), 'renku-release-verify-'));

  const aboutOutput = run(nodeExecutable, [cliEntry, 'about']);
  assertAboutOutput(aboutOutput, release.version);
  run(nodeExecutable, [cliEntry, 'init', path.join(testHome, 'movies'), '--json'], testHome);
  run(nodeExecutable, [cliEntry, 'create', 'release-smoke', '--title', 'Release Smoke', '--json'], testHome);
  verifyStudioModule(nodeExecutable, path.join(productRoot, 'app'), testHome);
  console.log(`Runtime verified Renku ${release.version} ${release.target}: CLI and Studio module load passed; Studio HTTP startup was not tested.`);
  return verificationReport(release, 'runtime');
}

export function verifyProductStructure(productRoot) {
  const releasePath = path.join(productRoot, 'RELEASE.json');
  if (!existsSync(releasePath)) {
    throw new Error('Usage: verify-product.mjs <renku-product-root>');
  }
  const release = JSON.parse(readFileSync(releasePath, 'utf8'));
  const target = requireReleaseTarget(release.target);
  if (
    release.runtime?.kind !== 'bundled-node' ||
    release.runtime?.nodeVersion !== BUNDLED_NODE_VERSION
  ) {
    throw new Error(`RELEASE025 Invalid bundled Node contract for ${target.id}.`);
  }
  const runtimeRoot = path.join(productRoot, 'runtime', 'node');
  const installerName = target.platform === 'win32' ? 'install.ps1' : 'install.sh';
  if (!existsSync(path.join(productRoot, 'distribution', installerName))) {
    throw new Error(`RELEASE025 Missing bundled updater for ${target.id}.`);
  }
  if (!existsSync(path.join(productRoot, 'distribution', 'install-codex-plugin.mjs'))) {
    throw new Error(`RELEASE025 Missing bundled Codex plugin installer for ${target.id}.`);
  }
  if (!existsSync(path.join(productRoot, 'distribution', 'codex-cli.mjs'))) {
    throw new Error(`RELEASE025 Missing bundled Codex CLI discovery for ${target.id}.`);
  }
  if (!existsSync(path.join(productRoot, 'distribution', 'earlier-plugin-source.mjs'))) {
    throw new Error(`RELEASE025 Missing bundled earlier plugin source for ${target.id}.`);
  }
  for (const name of ['discovery.mjs', 'command.mjs', 'checkout.mjs', 'plugin-folder.mjs', 'plugin.mjs']) {
    if (!existsSync(path.join(productRoot, 'distribution', 'claude', name))) {
      throw new Error(`RELEASE025 Missing bundled Claude plugin module ${name} for ${target.id}.`);
    }
  }
  const nodeExecutable = targetNodeExecutable(runtimeRoot, target);
  if (!existsSync(nodeExecutable)) {
    throw new Error(`RELEASE025 Missing ${target.id} Node executable: ${nodeExecutable}`);
  }

  assertStudioOnlyProduct(productRoot);
  assertNoForbiddenFiles(productRoot);
  assertTargetNativeDependencies(productRoot, target);
  assertStudioWebAssets(path.join(productRoot, 'app'));
  assertPackagedRelativeImports(path.join(productRoot, 'app'));
  console.log(`Structurally verified Renku ${release.version} ${release.target}.`);
  return { release, target, nodeExecutable };
}

function run(executable, args, homeDir) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    env: homeDir ? verificationEnvironment(homeDir) : process.env,
  });
  if (result.status !== 0) {
    throw new Error(`RELEASE020 Smoke command failed:\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

export function assertAboutOutput(output, version) {
  let about;
  try {
    about = JSON.parse(output);
  } catch {
    throw new Error('RELEASE020 Renku about did not return valid JSON.');
  }
  if (about.binary !== 'renku' || about.version !== version) {
    throw new Error(
      `RELEASE020 Renku about reported an unexpected product identity: ${output.trim()}`
    );
  }
}

function verificationEnvironment(homeDir) {
  return {
    ...process.env,
    HOME: homeDir,
    USERPROFILE: homeDir,
    LOCALAPPDATA: path.join(homeDir, 'AppData', 'Local'),
    XDG_CONFIG_HOME: path.join(homeDir, '.config'),
  };
}

export function assertStudioWebAssets(appRoot) {
  const dist = path.join(appRoot, 'node_modules', '@gorenku', 'studio', 'dist');
  const index = path.join(dist, 'index.html');
  const assets = path.join(dist, 'assets');
  if (!existsSync(index) || !statSync(index).isFile() ||
      !existsSync(assets) || !statSync(assets).isDirectory() ||
      readdirSync(assets).length === 0) {
    throw new Error(`RELEASE022 Missing built Studio web assets: ${dist}`);
  }
}

// Commands load lazily, so a file left out of a workspace package's `files`
// list only fails when that command runs. Check every relative import of the
// packaged Renku code instead of relying on the smoke commands to reach it.
export function assertPackagedRelativeImports(appRoot) {
  const missing = [];
  for (const packageRoot of packagedRenkuRoots(appRoot)) {
    for (const file of javascriptFiles(packageRoot)) {
      for (const specifier of relativeImportSpecifiers(readFileSync(file, 'utf8'))) {
        if (!existsSync(path.resolve(path.dirname(file), specifier))) {
          missing.push(`${path.relative(appRoot, file)} -> ${specifier}`);
        }
      }
    }
  }
  if (missing.length > 0) {
    throw new Error(`RELEASE095 Packaged modules import files that are missing:\n${missing.join('\n')}`);
  }
}

function packagedRenkuRoots(appRoot) {
  const scope = path.join(appRoot, 'node_modules', '@gorenku');
  const packages = existsSync(scope)
    ? readdirSync(scope).map((name) => realpathSync(path.join(scope, name)))
    : [];
  return [realpathSync(appRoot), ...packages];
}

function javascriptFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : javascriptFiles(entryPath);
    }
    return /\.m?js$/.test(entry.name) ? [entryPath] : [];
  });
}

function relativeImportSpecifiers(source) {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.\.?\/[^'"]+)\1/g;
  return [...source.matchAll(pattern)].map((match) => match[2]);
}

export function verifyStudioModule(executable, appRoot, homeDir) {
  const result = spawnSync(executable, ['--input-type=module', '--eval', `
    const studio = await import('@gorenku/studio/server');
    if (typeof studio.startMovieStudioServer !== 'function') {
      throw new Error('Studio server entrypoint is missing.');
    }
  `], {
    cwd: appRoot,
    env: verificationEnvironment(homeDir),
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (result.status !== 0) {
    throw new Error(`RELEASE022 Studio module verification failed: ${result.error?.message ?? result.stderr}`);
  }
}

function assertTargetNativeDependencies(productRoot, target) {
  const appRoot = path.join(productRoot, 'app');
  const coreRoot = realpathSync(
    path.join(appRoot, 'node_modules', '@gorenku', 'studio-core')
  );
  const requireFromCore = createRequire(path.join(coreRoot, 'package.json'));
  const betterSqlitePackage = resolvePackageManifest(
    requireFromCore,
    'better-sqlite3'
  );
  const betterSqliteRoot = path.dirname(betterSqlitePackage);
  const betterSqliteManifest = JSON.parse(readFileSync(betterSqlitePackage, 'utf8'));
  if (!betterSqliteManifest.version?.startsWith('13.')) {
    throw new Error(
      `RELEASE026 Product requires better-sqlite3 13; received ${betterSqliteManifest.version ?? 'unknown'}.`
    );
  }
  if (betterSqliteManifest.dependencies?.['prebuild-install']) {
    throw new Error('RELEASE026 better-sqlite3 still depends on prebuild-install.');
  }
  const sqlitePrebuild = path.join(
    betterSqliteRoot,
    'prebuilds',
    `${target.id}.node`
  );
  if (!existsSync(sqlitePrebuild)) {
    throw new Error(`RELEASE026 Missing better-sqlite3 prebuild: ${sqlitePrebuild}`);
  }

  const drizzleKitPackage = resolvePackageManifest(requireFromCore, 'drizzle-kit');
  const requireFromDrizzleKit = createRequire(drizzleKitPackage);
  const esbuildPackage = resolvePackageManifest(requireFromDrizzleKit, 'esbuild');
  const requireFromEsbuild = createRequire(esbuildPackage);
  try {
    requireFromEsbuild.resolve(`@esbuild/${target.id}/package.json`);
  } catch (error) {
    throw new Error(
      `RELEASE026 Missing esbuild package for ${target.id}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function resolvePackageManifest(requireFromOwner, packageName) {
  let current = path.dirname(requireFromOwner.resolve(packageName));
  while (current !== path.dirname(current)) {
    const manifestPath = path.join(current, 'package.json');
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (manifest.name === packageName) {
        return manifestPath;
      }
    }
    current = path.dirname(current);
  }
  throw new Error(`RELEASE026 Could not resolve package manifest for ${packageName}.`);
}

function verificationReport(release, level) {
  return {
    product: 'renku',
    version: release.version,
    target: release.target,
    level,
    studioHttpStartup: 'not-tested',
    verifier: `${process.platform}-${process.arch}`,
    verifiedAt: new Date().toISOString(),
  };
}

export function writeVerificationReport(filePath, report) {
  writeFileSync(filePath, `${JSON.stringify(report, null, 2)}\n`);
}

function assertNoForbiddenFiles(root) {
  const forbidden = ['.git', '.env', 'urban-basilica', 'sample-project'];
  const visit = (folder) => {
    for (const name of readdirSync(folder)) {
      const lower = name.toLowerCase();
      if (forbidden.some((value) => lower === value || lower.startsWith(`${value}.`))) {
        throw new Error(`RELEASE023 Forbidden release input: ${path.join(folder, name)}`);
      }
      const absolute = path.join(folder, name);
      if (statSync(absolute).isDirectory()) {
        visit(absolute);
      } else if (isScannableFile(absolute)) {
        const contents = readFileSync(absolute, 'utf8').toLowerCase();
        if (contents.includes('urban-basilica') || contents.includes('/users/keremk')) {
          throw new Error(`RELEASE023 Forbidden release content: ${absolute}`);
        }
      }
    }
  };
  visit(root);
}

export function assertStudioOnlyProduct(root) {
  const forbiddenProductRoots = ['plugin', '.agents', '.codex-plugin', '.claude-plugin', 'skills'];
  const found = forbiddenProductRoots.filter((name) => existsSync(path.join(root, name)));
  if (found.length > 0) {
    throw new Error(`RELEASE024 Studio product contains plugin-owned paths: ${found.join(', ')}`);
  }
}

function isScannableFile(file) {
  return statSync(file).size <= 5_000_000 &&
    ['.js', '.json', '.md', '.txt', '.toml', '.yaml', '.yml'].includes(path.extname(file));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const productRoot = path.resolve(args[0] ?? '');
  const modeIndex = args.indexOf('--mode');
  const mode = modeIndex >= 0 ? args[modeIndex + 1] : 'runtime';
  const reportIndex = args.indexOf('--report');
  const reportPath = reportIndex >= 0 ? args[reportIndex + 1] : undefined;
  let report;
  if (mode === 'runtime') {
    report = await verifyProduct(productRoot);
  } else if (mode === 'structural') {
    const { release } = verifyProductStructure(productRoot);
    report = verificationReport(release, 'structural');
  } else {
    throw new Error(`RELEASE025 Unsupported verification mode: ${mode}.`);
  }
  if (reportPath) {
    writeVerificationReport(path.resolve(reportPath), report);
  }
}
