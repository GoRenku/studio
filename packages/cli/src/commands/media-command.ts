import { createProjectDataService } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { renderMediaImport } from './media-import/output.js';
import type { RenkuCliIo } from '../cli.js';
import {
  mediaImportCommandHandler,
  type MediaCommandFlags,
} from './media-import/command.js';
import {
  dispatchCliCommand,
  writeJson,
  type CliCommandRuntime,
} from './structured-command.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

export async function runMediaCommand(options: {
  input: string[];
  flags: MediaCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  providerCatalog?: ProviderCatalog;
}): Promise<number> {
  if (options.flags.dryRun) {
    throw mediaImportDryRunUnsupported();
  }
  const runtime: CliCommandRuntime = {
    projectName: options.flags.project,
    homeDir: options.homeDir,
    json: options.json,
    io: options.io,
    projectDataService: createProjectDataService(),
    providerCatalog: options.providerCatalog,
  };
  const result = await dispatchCliCommand({
    commandPath: options.input,
    flags: options.flags,
    runtime,
    handlers: [mediaImportCommandHandler],
    unknownCommand: unknownMediaCommand,
  });
  if (options.json) {
    writeJson(options.io, result);
  } else {
    options.io.stdout.log(renderMediaImport(result as Parameters<typeof renderMediaImport>[0]));
  }
  return 0;
}

/** media import writes or refuses; it has no rehearsal, so --dry-run must never be ignored and write. */
function mediaImportDryRunUnsupported(): StructuredError {
  return new StructuredError({
    code: 'CLI_MEDIA_IMPORT_DRY_RUN_UNSUPPORTED',
    message: 'media import has no dry run: it checks everything first and writes nothing when any check fails.',
    suggestion: 'Run media import without --dry-run. A list in --file is checked in full before anything is written.',
  });
}

function unknownMediaCommand(commandPath: readonly string[]): StructuredError {
  return new StructuredError({
    code: 'CLI023',
    message: `Unknown media command: ${commandPath.join(' ') || '(none)'}.`,
    suggestion: 'Use media import.',
  });
}
