import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import {
  castStandInSchema,
  propStandInSchema,
  type CastStandIn,
  type PropStandIn,
} from '@gorenku/studio-core/client';
import { createProjectDataService, type ProjectDataService } from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../cli.js';
import { readRequiredJsonInput, requiredFlag, writeJson } from './command-io.js';
import { parseExpectedVersionFlag } from './staging-document-flags.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';

export interface StandInCommandFlags {
  file?: string;
  project?: string;
  cast?: string;
  prop?: string;
  expectedVersion?: string;
}

interface StandInOwner {
  family: 'cast' | 'prop';
  schema: unknown;
  idFlag: '--cast' | '--prop';
  id(flags: StandInCommandFlags): string | undefined;
  read(service: ProjectDataService, input: { homeDir?: string; projectName?: string; id: string }): Promise<unknown>;
  write(service: ProjectDataService, input: { homeDir?: string; projectName?: string; id: string; expectedVersion: number | null; standIn: unknown; filePath?: string }): Promise<{ project: { projectName: string }; resourceKeys: string[] }>;
}

/** The two kinds of stand-in owner, each mapped to its Core commands. */
const STAND_IN_OWNERS: Record<'cast' | 'prop', StandInOwner> = {
  cast: {
    family: 'cast',
    schema: castStandInSchema,
    idFlag: '--cast',
    id: (flags) => flags.cast,
    read: (service, { id, ...rest }) => service.readCastStandIn({ ...rest, castMemberId: id }),
    write: (service, { id, standIn, ...rest }) => service.writeCastStandIn({ ...rest, castMemberId: id, standIn: standIn as CastStandIn }),
  },
  prop: {
    family: 'prop',
    schema: propStandInSchema,
    idFlag: '--prop',
    id: (flags) => flags.prop,
    read: (service, { id, ...rest }) => service.readPropStandIn({ ...rest, propId: id }),
    write: (service, { id, standIn, ...rest }) => service.writePropStandIn({ ...rest, propId: id, standIn: standIn as PropStandIn }),
  },
};

/** `renku cast stand-in <schema|show|write>` and `renku prop stand-in <schema|show|write>` */
export async function runStandInCommand(options: {
  owner: 'cast' | 'prop';
  subcommand: string | undefined;
  flags: StandInCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number> {
  const owner = STAND_IN_OWNERS[options.owner];
  const service = createProjectDataService();
  const target = () => ({
    homeDir: options.homeDir,
    projectName: options.flags.project,
    id: requiredFlag(owner.id(options.flags), owner.idFlag),
  });
  switch (options.subcommand) {
    case 'schema':
      writeJson(options.io, { standIn: owner.schema });
      return 0;
    case 'show':
      writeJson(options.io, await owner.read(service, target()));
      return 0;
    case 'write': {
      const command = `${owner.family} stand-in write`;
      const standIn = await readRequiredJsonInput(options.flags.file, command);
      const report = await owner.write(service, {
        ...target(),
        expectedVersion: parseExpectedVersionFlag(options.flags.expectedVersion),
        standIn,
        ...(options.flags.file && options.flags.file !== '-' ? { filePath: options.flags.file } : {}),
      });
      await appendStudioResourceChangedEvent({
        runtime: { projectName: options.flags.project, homeDir: options.homeDir, json: options.json, io: options.io, projectDataService: service },
        report,
        command,
      });
      writeJson(options.io, report);
      return 0;
    }
    default:
      throw new StructuredError({
        code: 'CLI101',
        message: `Unknown ${owner.family} stand-in command.`,
        issues: [createDiagnosticError('CLI101', `Unknown ${owner.family} stand-in command.`, { path: [owner.family, 'stand-in', options.subcommand ?? ''] }, 'Use schema, show, or write.')],
        suggestion: `Use a supported ${owner.family} stand-in command.`,
      });
  }
}
