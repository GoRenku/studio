import { disconnectAiAppsFromRenkuCloud } from '@gorenku/studio-core/server';
import { deleteCloudSession } from '@gorenku/studio-core/server/cloud-account';
import type { RunCloudCommandOptions } from './cloud-command.js';

/** Forgets the Renku Cloud sign-in on this computer, and signs Codex and Claude Code out of Renku Cloud. */
export async function runCloudSignOutCommand(options: RunCloudCommandOptions): Promise<number> {
  const removed = await deleteCloudSession({ homeDir: options.homeDir });
  if (!options.json) {
    options.io.stdout.log(removed ? 'Signed out of Renku Cloud on this computer.' : 'This computer was not signed in to Renku Cloud.');
  }
  disconnectAiAppsFromRenkuCloud();
  if (options.json) {
    options.io.stdout.log(JSON.stringify({ signedIn: false, removed, aiAppsDisconnected: true }, null, 2));
  }
  return 0;
}
