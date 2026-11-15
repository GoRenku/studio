// Publishes the sample film to Renku Cloud's bucket, for the person who deploys (decision D2 of
// plan 0261: every account's sample film names the same release blobs; nothing is copied):
// 1. installs the sample film with Core's own local install into a work folder's library
//    (the latest GitHub release, or --archive with --version);
// 2. exports its database rows as scripts/project-database-export.mjs does for the Project
//    template, and builds its file index (path, kind, size, SHA-256, content type and a blob key
//    under sample-film/<version>/blobs/<uuid>), leaving .renku/ and tmp/ out;
// 3. puts each blob with `wrangler r2 object put`, one call per file, then
//    sample-film/<version>/template.json, and last sample-film/latest.json naming the version.
// It looks the release's version up first, and each version has its own work folder, which keeps
// the installed sample, the template with its blob keys and the keys already put to each
// destination: a run that stopped goes on and skips them, and a new release starts afresh.
// Usage: `pnpm publish:sample-film` from the repository root builds Core and runs this with
// --remote. Directly, from packages/cloud after Core is built:
//   node scripts/publish-sample-film.mjs --remote [--work-folder <folder>]
//   node scripts/publish-sample-film.mjs --local [--persist-to <folder>] [--work-folder <folder>]
//   either with --archive <sample-project-x.y.z.tar.gz> --version <x.y.z> to publish an archive
//   on this computer instead of GitHub's latest release.
// --work-folder holds one folder per version (default renku-sample-film-publish in the temporary
// folder). --remote writes to the renku-cloud bucket on Cloudflare with your Wrangler sign-in; --local
// writes to Wrangler's local R2 (the end-to-end check's, with --persist-to). It prints what it
// puts and nothing of your sign-in.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  contentTypeForProjectFile,
  createLocalCoreHost,
  installProcessCoreHost,
  installSampleFilmWithOptions,
  PROJECT_TRANSFER_EXCLUDED_FOLDERS,
  resolveSampleFilmRelease,
  SAMPLE_FILM_PROJECT_NAME,
} from '@gorenku/studio-core/server';
import { exportProjectDatabase } from './project-database-export.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = path.join(packageRoot, 'node_modules', '.bin', 'wrangler');
const VERSION = /^\d+\.\d+\.\d+$/;

function fail(code, message) {
  console.error(`${code} ${message}`);
  process.exit(1);
}

const { values: options } = parseArgs({
  options: {
    remote: { type: 'boolean', default: false },
    local: { type: 'boolean', default: false },
    'persist-to': { type: 'string' },
    'work-folder': { type: 'string' },
    archive: { type: 'string' },
    version: { type: 'string' },
  },
});
if (options.remote === options.local) fail('CLOUD_SAMPLE_FILM_PUBLISH_TARGET', 'Choose where to publish: --remote (the renku-cloud bucket on Cloudflare) or --local (Wrangler\'s local R2).');
if (options.remote && options['persist-to']) fail('CLOUD_SAMPLE_FILM_PUBLISH_TARGET', '--persist-to names a local R2 folder; it goes with --local.');
if (Boolean(options.archive) !== Boolean(options.version)) fail('CLOUD_SAMPLE_FILM_PUBLISH_ARCHIVE', 'An --archive is published with its --version, and a --version names an --archive.');
if (options.version && !VERSION.test(options.version)) fail('CLOUD_SAMPLE_FILM_PUBLISH_ARCHIVE', `--version ${options.version} is not a version such as 1.2.3.`);

const bucketName = await readBucketName();
const installation = options.archive
  ? await archiveRelease(options.archive, options.version)
  : { release: await resolveSampleFilmRelease(fetch) };
const { version } = installation.release;
const workFolder = path.join(path.resolve(options['work-folder'] ?? path.join(os.tmpdir(), 'renku-sample-film-publish')), version);
const homeDir = path.join(workFolder, 'home');
const library = path.join(workFolder, 'library');
const projectFolder = path.join(library, SAMPLE_FILM_PROJECT_NAME);
const installedFile = path.join(workFolder, 'installed.json');
const templateFile = path.join(workFolder, 'template.json');
// The keys already put, kept apart for each bucket, so a run into Wrangler's local R2 never
// counts for the bucket on Cloudflare.
const destination = options.remote
  ? `remote-${bucketName}`
  : `local-${options['persist-to'] ? createHash('sha256').update(path.resolve(options['persist-to'])).digest('hex').slice(0, 12) : 'default'}`;
const ledgerFile = path.join(workFolder, `put-${destination}.json`);
installProcessCoreHost(createLocalCoreHost());

await installRelease();
const template = await buildTemplate(version);
await fs.writeFile(templateFile, `${JSON.stringify(template)}\n`);
console.log(`Sample film ${version}: ${template.files.filter((entry) => entry.kind === 'file').length} files, ${template.database.tables.length} tables. Template: ${templateFile}`);

const uploaded = new Set(await readJson(ledgerFile, []));
const blobs = [...new Map(template.files.filter((entry) => entry.kind === 'file').map((entry) => [entry.blobKey, entry])).values()];
const waiting = blobs.filter((entry) => !uploaded.has(entry.blobKey));
console.log(`${blobs.length - waiting.length} blobs are in the bucket already; putting ${waiting.length}.`);
await forEachLimited(waiting, options.local ? 1 : 4, async (entry) => {
  await putObject(entry.blobKey, path.join(projectFolder, entry.path), entry.contentType);
  uploaded.add(entry.blobKey);
  await fs.writeFile(ledgerFile, JSON.stringify([...uploaded]));
  console.log(`Put ${entry.blobKey} (${entry.size} bytes): ${entry.path}`);
});
await putObject(`sample-film/${version}/template.json`, templateFile, 'application/json');
console.log(`Put sample-film/${version}/template.json`);
const latestFile = path.join(workFolder, 'latest.json');
await fs.writeFile(latestFile, JSON.stringify({ version }));
await putObject('sample-film/latest.json', latestFile, 'application/json');
console.log(`Put sample-film/latest.json: Renku Cloud now places sample film ${version} (${options.remote ? `bucket ${bucketName} on Cloudflare` : `Wrangler's local R2${options['persist-to'] ? ` in ${options['persist-to']}` : ''}`}).`);

/** The bucket the Worker binds, from wrangler.jsonc. */
async function readBucketName() {
  const config = await fs.readFile(path.join(packageRoot, 'wrangler.jsonc'), 'utf8');
  const bucket = /"bucket_name"\s*:\s*"([^"]+)"/.exec(config)?.[1];
  if (!bucket) fail('CLOUD_SAMPLE_FILM_PUBLISH_BUCKET', 'wrangler.jsonc names no R2 bucket.');
  return bucket;
}

async function readJson(file, missing) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return missing;
    throw error;
  }
}

/** Installs the release with Core's local install, once per version's work folder. */
async function installRelease() {
  if (await readJson(installedFile, null)) {
    console.log(`Going on with sample film ${version}, installed in ${workFolder}.`);
    return;
  }
  await fs.rm(library, { recursive: true, force: true });
  await fs.mkdir(path.join(homeDir, '.config', 'renku'), { recursive: true });
  await fs.writeFile(path.join(homeDir, '.config', 'renku', 'config.yaml'), `version: 0.1.0\nstorageRoot: ${library}\n`);
  console.log(options.archive ? `Installing sample film ${version} from ${options.archive} with Core's local install…` : `Installing sample film ${version}, GitHub's latest release, with Core's local install…`);
  const report = await installSampleFilmWithOptions({ homeDir }, installation);
  await fs.writeFile(installedFile, JSON.stringify({ version }));
  console.log(`Installed ${report.title} ${version}.`);
}

/** A release whose archive is a file on this computer, read by the install as it reads a download. */
async function archiveRelease(archive, releaseVersion) {
  const archivePath = path.resolve(archive);
  const { size } = await fs.stat(archivePath);
  return {
    release: { version: releaseVersion, archiveUrl: pathToFileURL(archivePath).href, archiveBytes: size },
    fetcher: async () => new Response(Readable.toWeb(createReadStream(archivePath))),
  };
}

async function sha256Of(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Every folder and file of the installed sample, apart from .renku/ and tmp/; a symbolic link stops the publish. */
async function listEntries() {
  const entries = [];
  const walk = async (folder, relative) => {
    for (const dirent of (await fs.readdir(folder, { withFileTypes: true })).sort((left, right) => (left.name < right.name ? -1 : 1))) {
      const projectPath = relative ? `${relative}/${dirent.name}` : dirent.name;
      if (!relative && PROJECT_TRANSFER_EXCLUDED_FOLDERS.includes(dirent.name)) continue;
      const absolute = path.join(folder, dirent.name);
      if (dirent.isSymbolicLink()) fail('CLOUD_SAMPLE_FILM_PUBLISH_LINK', `${projectPath} is a symbolic link; a Project holds none.`);
      const stats = await fs.stat(absolute);
      if (dirent.isDirectory()) {
        entries.push({ kind: 'folder', path: projectPath, modifiedMs: Math.round(stats.mtimeMs) });
        await walk(absolute, projectPath);
      } else if (dirent.isFile()) {
        entries.push({ kind: 'file', path: projectPath, modifiedMs: Math.round(stats.mtimeMs), size: stats.size, sha256: await sha256Of(absolute), contentType: contentTypeForProjectFile(projectPath) });
      }
    }
  };
  await walk(projectFolder, '');
  return entries;
}

/** The release's template: its rows and its file index, keeping the blob keys a run before gave the same contents. */
async function buildTemplate(releaseVersion) {
  const earlier = await readJson(templateFile, null);
  const keyOf = new Map((earlier?.files ?? []).filter((entry) => entry.kind === 'file').map((entry) => [entry.sha256, entry.blobKey]));
  const files = (await listEntries()).map((entry) => {
    if (entry.kind === 'folder') return entry;
    if (!keyOf.has(entry.sha256)) keyOf.set(entry.sha256, `sample-film/${releaseVersion}/blobs/${randomUUID()}`);
    return { ...entry, blobKey: keyOf.get(entry.sha256) };
  });
  return {
    version: releaseVersion,
    projectName: SAMPLE_FILM_PROJECT_NAME,
    database: exportProjectDatabase(path.join(projectFolder, '.renku', 'project.sqlite')),
    files,
  };
}

/** One `wrangler r2 object put`; Wrangler's own output is shown only when it fails. */
async function putObject(key, file, contentType) {
  const target = options.remote ? ['--remote'] : ['--local', ...(options['persist-to'] ? ['--persist-to', path.resolve(options['persist-to'])] : [])];
  const args = ['r2', 'object', 'put', `${bucketName}/${key}`, '--file', file, '--content-type', contentType, ...target];
  const output = [];
  const code = await new Promise((resolve, reject) => {
    const child = spawn(wrangler, args, { cwd: packageRoot, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (code !== 0) {
    console.error(Buffer.concat(output).toString('utf8'));
    fail('CLOUD_SAMPLE_FILM_PUBLISH_PUT_FAILED', `wrangler r2 object put ${bucketName}/${key} failed; run the script again to go on.`);
  }
}

async function forEachLimited(items, limit, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await work(item);
    }
  }));
}
