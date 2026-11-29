// Moving the eval's Project between the eval person's computer and their
// Renku Cloud account, through the cloud's own paths: `renku cloud upload`
// and `renku cloud download` with the CLI on the computer, and renku_download
// for the Project's tmp/ folder, which those leave where it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { runLocalRenkuJson } from './eval-renku.mjs';

/** Sends the computer's Project to the account and makes it the account's current Project, as `renku create` made it on the computer. */
export async function placeProjectInCloud({ computer, projectName, worker, workerAgent }) {
  await signInComputer(computer, worker);
  await runLocalRenkuJson(computer.homeDir, ['cloud', 'upload', '--project', projectName], computer.homeDir);
  await workerAgent.commands([{ args: ['project', 'open', projectName, '--json'] }]);
}

/**
 * Replaces the computer's copy of the Project with the account's: its files
 * and database rows with `renku cloud download`, then its tmp/ folder as one
 * archive from renku_download.
 */
export async function copyProjectFromCloud({ computer, projectName, worker, workerAgent }) {
  const projectFolder = path.join(computer.library, projectName);
  await signInComputer(computer, worker);
  await fs.rm(projectFolder, { recursive: true, force: true });
  await runLocalRenkuJson(computer.homeDir, ['cloud', 'download', '--project', projectName], computer.homeDir);
  await copyTmpFolder({ projectFolder, projectName, workerAgent, archiveFile: path.join(computer.homeDir, 'tmp-folder.tar') });
}

async function copyTmpFolder({ projectFolder, projectName, workerAgent, archiveFile }) {
  await workerAgent.commands([{ args: ['project', 'open', projectName, '--json'] }]);
  const archive = await tmpFolderArchive(workerAgent);
  if (!archive) {
    return;
  }
  const response = await fetch(archive.archiveUrl);
  if (!response.ok) {
    throw new StructuredError({ code: 'CLOUD_EVAL_TMP_ARCHIVE_FAILED', message: `The tmp/ archive of ${projectName} answered ${response.status}.` });
  }
  await fs.writeFile(archiveFile, Buffer.from(await response.arrayBuffer()));
  const tmp = path.join(projectFolder, 'tmp');
  await fs.mkdir(tmp, { recursive: true });
  execFileSync('tar', ['-xf', archiveFile, '-C', tmp]);
  await fs.rm(archiveFile);
}

/** The tmp/ folder's archive link, or null when the Project has no tmp/ folder. */
async function tmpFolderArchive(workerAgent) {
  try {
    const { folders } = await workerAgent.tool('renku_download', { folders: ['tmp'] });
    return folders[0];
  } catch (error) {
    if (error?.code === 'CLOUD_DOWNLOAD_NOT_FOUND') {
      return null;
    }
    throw error;
  }
}

/** Signs the computer's renku in to the Worker with a valid agent token, as `renku cloud sign-in` leaves it. */
async function signInComputer(computer, worker) {
  const { token, expiresAt } = await worker.agentToken();
  const session = { origin: worker.origin, resource: `${worker.origin}/mcp`, clientId: 'renku-eval-launcher', tokenEndpoint: `${worker.origin}/unused`, accessToken: token, refreshToken: null, expiresAt };
  const file = path.join(computer.homeDir, '.config', 'renku', 'cloud-session.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(session), { mode: 0o600 });
}
