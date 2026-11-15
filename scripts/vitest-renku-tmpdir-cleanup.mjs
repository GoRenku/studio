import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const RUN_FOLDER_PREFIX = 'renku-vitest-run-';
const TEMP_VARIABLES = ['TMPDIR', 'TMP', 'TEMP'];

// Vitest global setup: gives this test run a temporary folder of its own.
// Test fixtures across the workspace create renku-* folders with fs.mkdtemp in
// os.tmpdir() and rely on this hook to remove them. Before the workers start,
// TMPDIR (and TMP and TEMP) name a new folder for this run, so os.tmpdir() in
// the workers and in the processes the tests start names it too; at teardown
// that folder goes with everything the run left in it. Suites running side by
// side never see, or remove, each other's folders. At startup the folders of
// earlier runs whose process has ended, as after a crash, are removed.
export default async function useRunTempFolder() {
  const systemTemp = os.tmpdir();
  await removeEndedRunFolders(systemTemp);
  const runFolder = await fs.mkdtemp(path.join(systemTemp, `${RUN_FOLDER_PREFIX}${process.pid}-`));
  const previous = Object.fromEntries(TEMP_VARIABLES.map((name) => [name, process.env[name]]));
  for (const name of TEMP_VARIABLES) {
    process.env[name] = runFolder;
  }
  return async () => {
    for (const name of TEMP_VARIABLES) {
      if (previous[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previous[name];
      }
    }
    await fs.rm(runFolder, { recursive: true, force: true });
  };
}

async function removeEndedRunFolders(systemTemp) {
  let entries;
  try {
    entries = await fs.readdir(systemTemp, { withFileTypes: true });
  } catch {
    return;
  }
  await Promise.all(entries
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(RUN_FOLDER_PREFIX))
    .filter((entry) => !isRunning(Number(entry.name.slice(RUN_FOLDER_PREFIX.length).split('-')[0])))
    .map(async (entry) => {
      try {
        await fs.rm(path.join(systemTemp, entry.name), { recursive: true, force: true });
      } catch {
        // Cleanup must never fail a test run; leftovers are retried next run.
      }
    }));
}

/** Whether the process of an earlier run is still running; one this user may not signal counts as running. */
function isRunning(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}
