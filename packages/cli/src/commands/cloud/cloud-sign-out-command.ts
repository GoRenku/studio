import { deleteCloudSession } from '@gorenku/studio-core/server/cloud-account';
import type { RunCloudCommandOptions } from './cloud-command.js';

/** Forgets the Renku Cloud sign-in on this computer. */
export async function runCloudSignOutCommand(options: RunCloudCommandOptions): Promise<number> {
  const removed = await deleteCloudSession({ homeDir: options.homeDir });
  if (options.json) {
    options.io.stdout.log(JSON.stringify({ signedIn: false, removed }, null, 2));
    return 0;
  }
  options.io.stdout.log(removed ? 'Signed out of Renku Cloud on this computer.' : 'This computer was not signed in to Renku Cloud.');
  return 0;
}
