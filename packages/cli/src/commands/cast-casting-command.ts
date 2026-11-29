import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { CASTING_CANDIDATE_STATUSES, type CastingCandidateStatus } from '@gorenku/studio-core/client';
import { createProjectDataService } from '@gorenku/studio-core/server';
import type { MediaEngine } from '@gorenku/studio-engines';
import type { RenkuCliIo } from '../cli.js';
import { readRequiredJsonInput, requiredFlag, writeJson } from './command-io.js';
import {
  appendStudioResourceChangedEvent,
  type StudioResourceChangedReport,
} from './studio-resource-event-command.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';

export interface CastCastingCommandFlags {
  file?: string;
  project?: string;
  cast?: string;
  look?: string;
  costume?: string;
  assetFile?: string[];
  status?: string;
}

interface CastCastingCommandContext {
  flags: CastCastingCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  mediaEngine?: MediaEngine;
  providerCatalog?: ProviderCatalog;
  service: ReturnType<typeof createProjectDataService>;
}

type CastCastingCommandHandler = (context: CastCastingCommandContext) => Promise<void>;

/**
 * `renku cast looks|wardrobe|casting ...`: thin wrappers over the core casting
 * commands, keyed by their command path.
 */
const CAST_CASTING_COMMANDS: Record<string, CastCastingCommandHandler> = {
  'looks show': async (context) => writeJson(context.io, await context.service.showCastLooks({
    ...projectInput(context),
    castMemberId: requiredFlag(context.flags.cast, '--cast'),
  })),
  'looks validate': async (context) => writeJson(context.io, await context.service.validateCastLooksPlan(await documentInput(context, 'cast looks validate'))),
  'looks write': async (context) => writeAndNotify(context, 'cast looks write', await context.service.writeCastLooksPlan(await documentInput(context, 'cast looks write'))),
  'wardrobe show': async (context) => writeJson(context.io, await context.service.showCastWardrobe({
    ...projectInput(context),
    castMemberId: requiredFlag(context.flags.cast, '--cast'),
  })),
  'wardrobe validate': async (context) => writeJson(context.io, await context.service.validateCastWardrobePlan(await documentInput(context, 'cast wardrobe validate'))),
  'wardrobe write': async (context) => writeAndNotify(context, 'cast wardrobe write', await context.service.writeCastWardrobePlan(await documentInput(context, 'cast wardrobe write'))),
  'casting round create': async (context) => writeAndNotify(context, 'cast casting round create', await createRound(context)),
  'casting show': async (context) => writeJson(context.io, await showCasting(context)),
  'casting candidate status': async (context) => writeAndNotify(context, 'cast casting candidate status', await setCandidateStatus(context)),
};

export async function runCastCastingCommand(options: {
  input: string[];
  flags: CastCastingCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  mediaEngine?: MediaEngine;
  providerCatalog?: ProviderCatalog;
}): Promise<number> {
  const handler = CAST_CASTING_COMMANDS[options.input.slice(0, 3).join(' ')]
    ?? CAST_CASTING_COMMANDS[options.input.slice(0, 2).join(' ')];
  if (!handler) {
    throw unknownCommand(options.input);
  }
  await handler({ ...options, service: createProjectDataService() });
  return 0;
}

/** Every casting command acts on --project, or the current project without it. */
function projectInput(context: CastCastingCommandContext) {
  return { homeDir: context.homeDir, projectName: context.flags.project };
}

async function documentInput(context: CastCastingCommandContext, command: string) {
  const filePath = requiredFlag(context.flags.file, '--file');
  return {
    ...projectInput(context),
    document: await readRequiredJsonInput(filePath, command),
    ...(filePath !== '-' ? { filePath } : {}),
  };
}

/** A round written in --file, or a round from the Project's casting defaults for --look or --costume. */
async function createRound(context: CastCastingCommandContext) {
  const { file, look, costume } = context.flags;
  if ([file, look, costume].filter((value) => value !== undefined).length !== 1) {
    throw exactlyOneFlag('Pass exactly one of --file, --look or --costume.',
      'Use --look <look-id> or --costume <costume-id> for a round from the casting defaults, or --file for a round with other models or counts.');
  }
  if (file !== undefined) {
    return context.service.createCastingRound(await documentInput(context, 'cast casting round create'));
  }
  const { createGenerationCostEstimator } = await import('./generation/cost-estimator.js');
  return context.service.createCastingRoundFromDefaults({
    ...projectInput(context),
    subject: look !== undefined ? { kind: 'castLook', id: look } : { kind: 'castCostume', id: costume! },
    estimator: createGenerationCostEstimator({ mediaEngine: context.mediaEngine, providerCatalog: context.providerCatalog }),
  });
}

async function writeAndNotify(context: CastCastingCommandContext, command: string, report: StudioResourceChangedReport): Promise<void> {
  await appendStudioResourceChangedEvent({
    runtime: {
      projectName: context.flags.project,
      homeDir: context.homeDir,
      json: context.json,
      io: context.io,
      projectDataService: context.service,
    },
    report,
    command,
  });
  writeJson(context.io, report);
}

/** A Look's casting rounds with --look, or a costume's character sheet rounds with --costume. */
function showCasting(context: CastCastingCommandContext) {
  const { look, costume } = context.flags;
  if ((look === undefined) === (costume === undefined)) {
    throw exactlyOneFlag('Pass exactly one of --look or --costume.', 'Use --look <look-id> for casting candidates or --costume <costume-id> for character sheets.');
  }
  return look !== undefined
    ? context.service.showCastingLook({ ...projectInput(context), lookId: look })
    : context.service.showCastingCostume({ ...projectInput(context), costumeId: costume! });
}

function exactlyOneFlag(message: string, suggestion: string): StructuredError {
  return new StructuredError({
    code: 'CLI174',
    message,
    issues: [createDiagnosticError('CLI174', message, { path: ['--look'], context: 'renku CLI arguments' }, suggestion)],
  });
}

/** One `--asset-file` answers with its candidate; several answer with every candidate, all changed or none. */
function setCandidateStatus(context: CastCastingCommandContext) {
  const assetFileIds = context.flags.assetFile ?? [];
  const status = candidateStatus(context.flags.status);
  if (assetFileIds.length > 1) {
    return context.service.setCastingCandidateStatuses({ ...projectInput(context), assetFileIds, status });
  }
  return context.service.setCastingCandidateStatus({
    ...projectInput(context),
    assetFileId: requiredFlag(assetFileIds[0], '--asset-file'),
    status,
  });
}

function candidateStatus(value: string | undefined): CastingCandidateStatus {
  const status = requiredFlag(value, '--status');
  if ((CASTING_CANDIDATE_STATUSES as readonly string[]).includes(status)) {
    return status as CastingCandidateStatus;
  }
  throw new StructuredError({
    code: 'CLI041',
    message: `Unknown casting candidate status: ${status}.`,
    issues: [createDiagnosticError('CLI041', 'Unknown casting candidate status.', { path: ['--status'], context: 'renku CLI arguments' }, 'Use candidate or hidden.')],
  });
}

function unknownCommand(input: string[]): StructuredError {
  return new StructuredError({
    code: 'CLI101',
    message: 'Unknown cast casting command.',
    issues: [
      createDiagnosticError(
        'CLI101',
        'Unknown cast casting command.',
        { path: ['cast', ...input] },
        'Use looks show|validate|write, wardrobe show|validate|write, casting round create, casting show, or casting candidate status.'
      ),
    ],
    suggestion: 'Use a supported cast casting command.',
  });
}
