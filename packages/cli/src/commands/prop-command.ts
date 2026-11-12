import {
  createDiagnosticError,
  StructuredError,
} from '@gorenku/studio-diagnostics';
import {
  createProjectDataService,
  type PropOperationDocument,
} from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../cli.js';
import {
  readRequiredJsonInput,
  requiredFlag,
  writeJson,
} from './command-io.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';
import { runStandInCommand } from './stand-in-command-handlers.js';

export async function runPropCommand(options: {
  input: string[];
  flags: {
    file?: string;
    prop?: string;
    dryRun?: boolean;
    project?: string;
    expectedVersion?: string;
  };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number> {
  const [subcommand, id] = options.input;
  if (subcommand === 'stand-in') {
    return runStandInCommand({
      owner: 'prop',
      subcommand: id,
      flags: options.flags,
      json: options.json,
      io: options.io,
      homeDir: options.homeDir,
    });
  }
  const service = createProjectDataService();
  const project = { homeDir: options.homeDir, projectName: options.flags.project };
  if (subcommand === 'list') {
    writeJson(options.io, await service.listProps(project));
    return 0;
  }
  if (subcommand === 'show') {
    writeJson(options.io, await service.readProp({
      ...project,
      propId: id ?? requiredFlag(options.flags.prop, '--prop'),
    }));
    return 0;
  }
  if (subcommand === 'context') {
    writeJson(options.io, await service.readPropContext({
      ...project,
      propId: requiredFlag(options.flags.prop, '--prop'),
    }));
    return 0;
  }
  if (subcommand === 'validate') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'prop validate');
    writeJson(options.io, await service.validatePropOperations({
      ...project,
      document: document as PropOperationDocument,
      filePath: filePath !== '-' ? filePath : undefined,
    }));
    return 0;
  }
  if (subcommand === 'apply') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'prop apply');
    const report = await service.applyPropOperations({
      ...project,
      document: document as PropOperationDocument,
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
        command: 'prop apply',
      });
    }
    writeJson(options.io, report);
    return 0;
  }
  throw new StructuredError({
    code: 'CLI151',
    message: 'Unknown prop command.',
    issues: [
      createDiagnosticError(
        'CLI151',
        'Unknown prop command.',
        { path: ['prop', subcommand ?? ''] },
        'Use list, show, context, validate, or apply.'
      ),
    ],
    suggestion: 'Use a supported prop command.',
  });
}
