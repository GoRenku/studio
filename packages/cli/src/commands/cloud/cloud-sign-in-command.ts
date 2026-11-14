import { signInToRenkuCloud } from '@gorenku/studio-core/server/cloud-account';
import { openStudioBrowser } from '../studio/browser-launch.js';
import type { RunCloudCommandOptions } from './cloud-command.js';

/** Signs this computer in to Renku Cloud in the browser, the same sign-in as the person's AI app. */
export async function runCloudSignInCommand(options: RunCloudCommandOptions): Promise<number> {
  const session = await signInToRenkuCloud({
    homeDir: options.homeDir,
    origin: options.cloudOrigin,
    openBrowser: openStudioBrowser,
    onSignInPage: (url, opened) => {
      if (options.json) {
        return;
      }
      options.io.stdout.log(opened ? 'Opening your browser to sign in to Renku Cloud…' : `Open this page to sign in to Renku Cloud:\n${url}`);
    },
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify({ signedIn: true, origin: session.origin }, null, 2));
    return 0;
  }
  options.io.stdout.log(`Signed in to Renku Cloud at ${session.origin}`);
  return 0;
}
