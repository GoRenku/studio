// The renku program on an eval person's computer: the real CLI with Engines'
// fictional providers composed in place of Renku's providers, as the eval's
// Worker composes them (fictional-provider-engines.ts).
import { runRenkuCli } from '@gorenku/studio-cli';
import { createLocalCoreHost, installProcessCoreHost } from '@gorenku/studio-core/server';
import { createMediaEngine } from '@gorenku/studio-engines';
import { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } from '@gorenku/studio-engines/testing';

installProcessCoreHost(createLocalCoreHost());
process.exitCode = await runRenkuCli(process.argv.slice(2), {
  mediaEngine: createMediaEngine([createAcmeMediaProvider()]),
  providerCatalog: FICTIONAL_PROVIDER_DESCRIPTORS,
});
