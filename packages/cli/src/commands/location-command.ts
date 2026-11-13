import {
  createDiagnosticError,
  StructuredError,
} from '@gorenku/studio-diagnostics';
import {
  createProjectDataService,
  type LocationOperationDocument,
} from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../cli.js';
import {
  readRequiredJsonInput,
  requiredFlag,
  writeJson,
} from './command-io.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';
import { runLocationWorldCommand } from './location-world-command.js';
import { runLocationSetLayoutCommand } from './location-set-layout-command.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

export async function runLocationCommand(options: {
  input: string[];
  flags: {
    file?: string;
    location?: string;
    dryRun?: boolean;
    project?: string;
    expectedVersion?: string;
  };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  providerCatalog?: ProviderCatalog;
}): Promise<number> {
  const [subcommand, id] = options.input;
  const service = createProjectDataService();
  const project = { homeDir: options.homeDir, projectName: options.flags.project };

  if (subcommand === 'set-layout') {
    return runLocationSetLayoutCommand({
      subcommand: id,
      flags: options.flags,
      json: options.json,
      io: options.io,
      homeDir: options.homeDir,
    });
  }

  if (subcommand === 'world') {
    return runLocationWorldCommand({
      ...options,
      input: options.input.slice(1),
    });
  }

  if (subcommand === 'list') {
    writeJson(options.io, await service.listLocations(project));
    return 0;
  }
  if (subcommand === 'show') {
    writeJson(
      options.io,
      await service.readLocation({
        ...project,
        locationId: id ?? requiredFlag(options.flags.location, '--location'),
      })
    );
    return 0;
  }
  if (subcommand === 'context') {
    writeJson(
      options.io,
      await service.readLocationContext({
        ...project,
        locationId: requiredFlag(options.flags.location, '--location'),
      })
    );
    return 0;
  }
  if (subcommand === 'validate') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'location validate');
    writeJson(
      options.io,
      await service.validateLocationOperations({
        ...project,
        document: document as LocationOperationDocument,
        filePath: filePath !== '-' ? filePath : undefined,
      })
    );
    return 0;
  }
  if (subcommand === 'apply') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'location apply');
    const report = await service.applyLocationOperations({
      ...project,
      document: document as LocationOperationDocument,
      filePath: filePath !== '-' ? filePath : undefined,
      dryRun: options.flags.dryRun,
    });
    if (!options.flags.dryRun) {
      await appendStudioResourceChangedEvent({
        runtime: {
          homeDir: options.homeDir,
          json: options.json,
          io: options.io,
          projectDataService: service,
        },
        report,
        command: 'location apply',
      });
    }
    writeJson(options.io, report);
    return 0;
  }

  throw new StructuredError({
    code: 'CLI111',
    message: 'Unknown location command.',
    issues: [
      createDiagnosticError(
        'CLI111',
        'Unknown location command.',
        { path: ['location', subcommand ?? ''] },
        'Use list, show, context, validate, apply, or world.'
      ),
    ],
    suggestion: 'Use a supported location command.',
  });
}
