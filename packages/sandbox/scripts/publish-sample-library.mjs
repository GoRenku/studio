// Operator script: publishes a sample film release into Renku Cloud's sample
// library, the reserved storage account every Renku Cloud account's "Open
// sample project" copies from inside storage. Each release becomes a save of
// the library's one project; files storage already has are not sent again.
// Run `pnpm build` first.
//
// Usage: OPERATOR_TOKEN=... node packages/sandbox/scripts/publish-sample-library.mjs \
//          --front-door <https://app.gorenku.com> [--archive <sample-project-x.y.z.tar.gz>] [--if-missing]
//   --archive     publish this release archive instead of the latest GitHub release
//   --if-missing  publish only when the library has no release yet (what `pnpm deploy:cloud` runs)
import { execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createProjectDataService } from '@gorenku/studio-core/server';
import { CloudStorageClient, FileHashCache, emptyProjectSaveState, listProjectFileEntries, writeProjectSave } from '@gorenku/studio-core/server/cloud-saves';

/** Must match the front door's SAMPLE_LIBRARY_SCOPE. */
const SAMPLE_LIBRARY_ACCOUNT = 'renku-sample-library';
const SAMPLE_FOLDER = 'sample-project';
const LATEST_RELEASE = 'https://api.github.com/repos/GoRenku/sample-project/releases/latest';

const options = readOptions(process.argv.slice(2));
const token = process.env.OPERATOR_TOKEN;
if (!token) {
  throw new Error('SANDBOX_SAMPLE_LIBRARY_TOKEN_MISSING Set OPERATOR_TOKEN to the front door operator secret.');
}
const client = new CloudStorageClient(`${options.frontDoor}/operator/storage/${SAMPLE_LIBRARY_ACCOUNT}`, { Authorization: `Bearer ${token}` });
const published = (await client.listProjects()).filter((project) => project.latest);
if (options.ifMissing && published.length > 0) {
  console.log(`The sample library already has a release (save ${published[0].latest.saveId}); nothing to publish.`);
  process.exit(0);
}

const startedAt = Date.now();
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-sample-library-'));
try {
  const archive = options.archive ?? (await downloadLatestRelease(work));
  const unpacked = path.join(work, 'unpacked');
  await fs.mkdir(unpacked);
  execFileSync('tar', ['-xzf', archive, '-C', unpacked]);
  const projectFolder = path.join(unpacked, SAMPLE_FOLDER);
  await fs.access(path.join(projectFolder, '.renku', 'project.sqlite')).catch(() => {
    throw new Error(`SANDBOX_SAMPLE_LIBRARY_ARCHIVE_INVALID ${archive} has no ${SAMPLE_FOLDER}/.renku/project.sqlite.`);
  });
  // Opening the project brings its database up to this Renku's schema, so every account starts current.
  const { id: projectId } = await createProjectDataService().resolveStudioProjectRef({ projectName: SAMPLE_FOLDER, storageRoot: unpacked });
  const state = emptyProjectSaveState(projectId);
  state.latestSaveId = published.find((project) => project.projectId === projectId)?.latest?.saveId ?? null;
  const entries = await listProjectFileEntries(projectFolder, new FileHashCache());
  const totalBytes = entries.reduce((total, entry) => total + entry.size, 0);
  console.log(`Publishing ${SAMPLE_FOLDER} (${projectId}): ${entries.length} files, ${(totalBytes / 1e6).toFixed(0)} MB`);
  const record = await writeProjectSave({
    client,
    projectFolder,
    filesFolder: projectFolder,
    folderName: SAMPLE_FOLDER,
    entries,
    state,
    onStoredFile: ({ files, bytes }) => process.stdout.write(`\r  ${files} files, ${(bytes / 1e6).toFixed(0)} MB sent`),
  });
  process.stdout.write('\n');
  console.log(record ? `Published as save ${record.saveId} in ${((Date.now() - startedAt) / 1000).toFixed(1)} s` : 'This release is already the library\'s latest; nothing changed.');
} finally {
  await fs.rm(work, { recursive: true, force: true });
}

async function downloadLatestRelease(folder) {
  const headers = { 'User-Agent': 'renku-cloud-operator', Accept: 'application/vnd.github+json' };
  const release = await (await fetch(LATEST_RELEASE, { headers })).json();
  const asset = (release.assets ?? []).find((candidate) => /^sample-project-\d+\.\d+\.\d+\.tar\.gz$/.test(candidate.name));
  if (!asset) {
    throw new Error(`SANDBOX_SAMPLE_LIBRARY_RELEASE_MISSING The latest sample release (${release.tag_name}) has no sample-project archive.`);
  }
  console.log(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(0)} MB) from GitHub`);
  const target = path.join(folder, asset.name);
  const response = await fetch(asset.browser_download_url, { headers: { 'User-Agent': headers['User-Agent'] } });
  if (!response.ok || !response.body) {
    throw new Error(`SANDBOX_SAMPLE_LIBRARY_DOWNLOAD_FAILED GitHub answered ${response.status} for ${asset.name}.`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
  return target;
}

function readOptions(args) {
  const values = { ifMissing: false };
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (name === '--if-missing') {
      values.ifMissing = true;
    } else if ((name === '--front-door' || name === '--archive') && args[index + 1]) {
      values[name === '--front-door' ? 'frontDoor' : 'archive'] = args[index + 1];
      index += 1;
    } else {
      throw new Error(`SANDBOX_SAMPLE_LIBRARY_USAGE Unexpected argument ${name}. Usage: --front-door <url> [--archive <file>] [--if-missing]`);
    }
  }
  if (!values.frontDoor) {
    throw new Error('SANDBOX_SAMPLE_LIBRARY_USAGE Pass --front-door.');
  }
  return { ...values, frontDoor: values.frontDoor.replace(/\/$/, '') };
}
