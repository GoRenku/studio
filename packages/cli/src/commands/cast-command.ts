import {
  createDiagnosticError,
  StructuredError,
} from '@gorenku/studio-diagnostics';
import {
  createProjectDataService,
  type CastDesignDocument,
  type CastOperationDocument,
} from '@gorenku/studio-core/server';
import type { MediaEngine } from '@gorenku/studio-engines';
import type { RenkuCliIo } from '../cli.js';
import {
  castVoiceCommandHandlers,
  type CastVoiceCommandFlags,
} from './cast-voice-command-handlers.js';
import {
  readRequiredJsonInput,
  requiredFlag,
  writeJson,
} from './command-io.js';
import { runCastArcCommand } from './cast-arc-command.js';
import { runStandInCommand } from './stand-in-command-handlers.js';
import { runCastCastingCommand } from './cast-casting-command.js';
import { dispatchCliCommand } from './structured-command.js';
import {
  appendStudioResourceChangedEvent,
  type StudioResourceChangedReport,
} from './studio-resource-event-command.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

export async function runCastCommand(options: {
  input: string[];
  flags: {
    file?: string;
    project?: string;
    cast?: string;
    voice?: string;
    registration?: string;
    design?: string;
    active?: boolean;
    dryRun?: boolean;
    look?: string;
    costume?: string;
    assetFile?: string[];
    status?: string;
    expectedVersion?: string;
    includeGenerationProvenance?: boolean;
    job?: string;
    receipt?: string;
  };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  mediaEngine?: MediaEngine;
  providerCatalog?: ProviderCatalog;
}): Promise<number> {
  const [subcommand, nested] = options.input;
  const service = createProjectDataService();
  const project = { homeDir: options.homeDir, projectName: options.flags.project };

  if (subcommand === 'list') {
    writeJson(options.io, await service.listCastMembers(project));
    return 0;
  }
  if (subcommand === 'show') {
    writeJson(
      options.io,
      await service.readCastMember({
        ...project,
        castMemberId: nested ?? requiredFlag(options.flags.cast, '--cast'),
      })
    );
    return 0;
  }
  if (subcommand === 'context') {
    writeJson(
      options.io,
      await service.readCastContext({
        ...project,
        castMemberId: requiredFlag(options.flags.cast, '--cast'),
        includeGenerationProvenance: options.flags.includeGenerationProvenance,
      })
    );
    return 0;
  }
  if (subcommand === 'validate') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'cast validate');
    writeJson(
      options.io,
      await service.validateCastOperations({
        ...project,
        document: document as CastOperationDocument,
        filePath: filePath !== '-' ? filePath : undefined,
      })
    );
    return 0;
  }
  if (subcommand === 'apply') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(filePath, 'cast apply');
    const report = await service.applyCastOperations({
      ...project,
      document: document as CastOperationDocument,
      filePath: filePath !== '-' ? filePath : undefined,
      dryRun: options.flags.dryRun,
    });
    if (!options.flags.dryRun) {
      await appendStudioResourceChangedEvent({
        runtime: cliRuntime(options, service),
        report,
        command: 'cast apply',
      });
    }
    writeJson(options.io, report);
    return 0;
  }
  if (subcommand === 'stand-in') {
    return runStandInCommand({
      owner: 'cast',
      subcommand: nested,
      flags: options.flags,
      json: options.json,
      io: options.io,
      homeDir: options.homeDir,
    });
  }
  if (subcommand === 'arc') {
    return runCastArcCommand({
      subcommand: nested,
      flags: options.flags,
      json: options.json,
      io: options.io,
      homeDir: options.homeDir,
    });
  }
  if (subcommand === 'looks' || subcommand === 'wardrobe' || subcommand === 'casting') {
    return runCastCastingCommand({
      input: options.input,
      flags: options.flags,
      json: options.json,
      io: options.io,
      homeDir: options.homeDir,
      mediaEngine: options.mediaEngine,
      providerCatalog: options.providerCatalog,
    });
  }
  if (subcommand === 'design') {
    if (nested === 'context') {
      writeJson(
        options.io,
        await service.readCastContext({
          ...project,
          castMemberId: requiredFlag(options.flags.cast, '--cast'),
          includeGenerationProvenance: options.flags.includeGenerationProvenance,
        })
      );
      return 0;
    }
    if (nested === 'list') {
      writeJson(
        options.io,
        await service.listCastDesigns({
          ...project,
          castMemberId: requiredFlag(options.flags.cast, '--cast'),
        })
      );
      return 0;
    }
    if (nested === 'show') {
      writeJson(
        options.io,
        await service.readCastDesign({
          ...project,
          active: options.flags.active,
          castMemberId: options.flags.cast,
          designId: options.flags.design,
        })
      );
      return 0;
    }
    if (nested === 'validate') {
      const filePath = requiredFlag(options.flags.file, '--file');
      const document = await readRequiredJsonInput(filePath, 'cast design validate');
      writeJson(
        options.io,
        await service.validateCastDesign({
          ...project,
          document: document as CastDesignDocument,
          filePath: filePath !== '-' ? filePath : undefined,
        })
      );
      return 0;
    }
    if (nested === 'write') {
      const filePath = requiredFlag(options.flags.file, '--file');
      const document = await readRequiredJsonInput(filePath, 'cast design write');
      const report = await service.writeCastDesign({
        ...project,
        document: document as CastDesignDocument,
        filePath: filePath !== '-' ? filePath : undefined,
      });
      await appendStudioResourceChangedEvent({
        runtime: cliRuntime(options, service),
        report,
        command: 'cast design write',
      });
      writeJson(options.io, report);
      return 0;
    }
    if (nested === 'set-active') {
      const report = await service.setActiveCastDesign({
        ...project,
        castMemberId: requiredFlag(options.flags.cast, '--cast'),
        designId: requiredFlag(options.flags.design, '--design'),
      });
      await appendStudioResourceChangedEvent({
        runtime: cliRuntime(options, service),
        report,
        command: 'cast design set-active',
      });
      writeJson(options.io, report);
      return 0;
    }
  }
  if (subcommand === 'voice') {
    const runtime = cliRuntime(options, service);
    const result = await dispatchCliCommand({
      commandPath: options.input.slice(1),
      flags: options.flags satisfies CastVoiceCommandFlags,
      runtime,
      handlers: castVoiceCommandHandlers,
      unknownCommand: unknownCastVoiceCommand,
    });
    if (
      nested === 'attach' ||
      nested === 'remove'
    ) {
      await appendStudioResourceChangedEvent({
        runtime,
        report: result as StudioResourceChangedReport,
        command: `cast voice ${options.input.slice(1).join(' ')}`,
      });
    }
    writeJson(options.io, result);
    return 0;
  }

  throw new StructuredError({
    code: 'CLI101',
    message: 'Unknown cast command.',
    issues: [
      createDiagnosticError(
        'CLI101',
        'Unknown cast command.',
        { path: ['cast', subcommand ?? ''] },
        'Use list, show, context, validate, apply, arc, stand-in, design, or voice.'
      ),
    ],
    suggestion: 'Use a supported cast command.',
  });
}

function unknownCastVoiceCommand(commandPath: readonly string[]): StructuredError {
  return new StructuredError({
    code: 'CLI120',
    message: `Unknown cast voice command: ${commandPath.join(' ') || '(none)'}.`,
    suggestion: 'Use cast voice list, show, validate, attach, or remove.',
  });
}

function cliRuntime(
  options: {
    flags: { project?: string };
    json: boolean;
    io: RenkuCliIo;
    homeDir?: string;
    providerCatalog?: ProviderCatalog;
  },
  projectDataService: ReturnType<typeof createProjectDataService>
) {
  return {
    projectName: options.flags.project,
    homeDir: options.homeDir,
    json: options.json,
    io: options.io,
    projectDataService,
    providerCatalog: options.providerCatalog,
  };
}
