// The real renku program with the fictional providers composed in place of
// Renku's providers. Scenarios spawn it the way the sandbox spawns the bundled
// CLI (CommandRuns) and the way an agent runs renku on its own computer.
import { runRenkuCli } from '@gorenku/studio-cli';

// The sandbox package does not depend on Engines, so the workspace's built
// Engines package is loaded by path.
const engines = new URL('../../../../engines/dist/', import.meta.url);
const { createMediaEngine } = await import(new URL('index.js', engines).href);
const { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } = await import(new URL('testing/fictional-provider.js', engines).href);

process.exitCode = await runRenkuCli(process.argv.slice(2), {
  mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
  providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
});
