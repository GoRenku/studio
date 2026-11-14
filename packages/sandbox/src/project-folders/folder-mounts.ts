import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectFolderLayout, SandboxUser } from './folder-layout.js';
import { PLACEHOLDER_CREDENTIALS, changeLayerArguments, savedViewArguments } from './mount-arguments.js';

const runProgram = promisify(execFile);
const MOUNT_WAIT_MS = 30_000;
const MOUNT_POLL_MS = 100;

/**
 * Mounts the saved view and stacks the change layer on it at the storage
 * root. Runs as root, before the process drops to the sandbox user. Both
 * programs keep running in the background until the container stops.
 */
export async function mountProjectFolders(layout: ProjectFolderLayout, user: SandboxUser): Promise<void> {
  for (const folder of [layout.savedView, layout.changes, layout.work, layout.cache, layout.storageRoot]) {
    await fs.mkdir(folder, { recursive: true });
  }
  for (const folder of [path.dirname(layout.changes), layout.changes, path.dirname(layout.storageRoot), layout.storageRoot]) {
    await fs.chown(folder, user.uid, user.gid);
  }
  await fs.writeFile(layout.credentialsFile, `${PLACEHOLDER_CREDENTIALS}\n`, { mode: 0o600 });
  await mount('s3fs', savedViewArguments(layout, user), layout.savedView);
  await mount('fuse-overlayfs', changeLayerArguments(layout), layout.storageRoot);
}

async function mount(program: string, args: string[], mountPoint: string): Promise<void> {
  try {
    await runProgram(program, args, { timeout: MOUNT_WAIT_MS });
  } catch (error) {
    throw mountFailure(program, mountPoint, (error as { stderr?: string }).stderr || (error instanceof Error ? error.message : String(error)));
  }
  const deadline = Date.now() + MOUNT_WAIT_MS;
  while (!(await isMounted(mountPoint))) {
    if (Date.now() > deadline) {
      throw mountFailure(program, mountPoint, `nothing was mounted there within ${MOUNT_WAIT_MS / 1000} seconds`);
    }
    await new Promise((resolve) => setTimeout(resolve, MOUNT_POLL_MS));
  }
}

async function isMounted(mountPoint: string): Promise<boolean> {
  const mounts = await fs.readFile('/proc/mounts', 'utf8');
  return mounts.split('\n').some((line) => line.split(' ')[1] === mountPoint);
}

function mountFailure(program: string, mountPoint: string, detail: string): StructuredError {
  return new StructuredError({
    code: 'SANDBOX_PROJECT_FOLDER_MOUNT_FAILED',
    message: `${program} could not mount ${mountPoint}: ${detail.trim().slice(0, 500)}`,
    suggestion: 'Reload the page to start the sandbox again.',
  });
}
