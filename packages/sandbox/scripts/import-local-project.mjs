// Operator script: uploads one local Renku project folder into a Renku Cloud
// account as that project's next save, using the Saver itself, so the
// sandbox restores it on its next start. Reads the folder; never writes to it.
// Run `pnpm --filter @gorenku/studio-sandbox build` first.
//
// Usage: OPERATOR_TOKEN=... node packages/sandbox/scripts/import-local-project.mjs \
//          --front-door <https://app.gorenku.com> --email <invited email> --project <path to project folder>
import path from 'node:path';
import { createProjectDataService } from '@gorenku/studio-core/server';
import { FileHashCache } from '../dist/saver/file-scan.js';
import { emptyProjectSaveState } from '../dist/saver/project-save-state.js';
import { mirrorTemporaryFiles, saveProject } from '../dist/saver/save-cycle.js';
import { StorageClient } from '../dist/saver/storage-client.js';

const options = readOptions(process.argv.slice(2));
const token = process.env.OPERATOR_TOKEN;
if (!token) {
  throw new Error('SANDBOX_IMPORT_TOKEN_MISSING Set OPERATOR_TOKEN to the front door operator secret.');
}
const authorization = { Authorization: `Bearer ${token}` };
const startedAt = Date.now();

const accountResponse = await fetch(`${options.frontDoor}/operator/accounts?email=${encodeURIComponent(options.email)}`, { headers: authorization });
if (!accountResponse.ok) {
  throw new Error(`SANDBOX_IMPORT_ACCOUNT_UNKNOWN ${await accountResponse.text()}`);
}
const { accountId } = await accountResponse.json();
const client = new StorageClient(`${options.frontDoor}/operator/storage/${accountId}`, authorization);

const projectFolder = path.resolve(options.project);
const folderName = path.basename(projectFolder);
const { id: projectId } = await createProjectDataService().resolveStudioProjectRef({ projectName: folderName, storageRoot: path.dirname(projectFolder) });
const state = emptyProjectSaveState(projectId);
state.latestSaveId = (await client.listProjects()).find((project) => project.projectId === projectId)?.latest?.saveId ?? null;

console.log(`Importing ${folderName} (${projectId}) into account ${accountId}${state.latestSaveId ? `, after save ${state.latestSaveId}` : ''}`);
const record = await saveProject({ client, hashCache: new FileHashCache(), projectFolder, folderName, state });
console.log(record ? `Saved ${record.saveId}: ${record.fileCount} files, ${(record.totalBytes / 1024 ** 2).toFixed(1)} MB` : 'Nothing changed since the last save.');
const mirror = await mirrorTemporaryFiles({ client, projectFolder, state });
console.log(`Temporary files: ${mirror.uploaded} uploaded, ${mirror.skipped.length} too large to keep${mirror.skipped.length ? ` (${mirror.skipped.join(', ')})` : ''}`);
console.log(`Done in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);

function readOptions(args) {
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!['--front-door', '--email', '--project'].includes(name) || !args[index + 1]) {
      throw new Error(`SANDBOX_IMPORT_USAGE Unexpected argument ${name}. Usage: --front-door <url> --email <email> --project <folder>`);
    }
    values[name.slice(2)] = args[index + 1];
  }
  if (!values['front-door'] || !values.email || !values.project) {
    throw new Error('SANDBOX_IMPORT_USAGE Pass --front-door, --email and --project.');
  }
  return { frontDoor: values['front-door'].replace(/\/$/, ''), email: values.email, project: values.project };
}
