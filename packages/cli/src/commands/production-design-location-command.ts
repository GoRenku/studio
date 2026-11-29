import {
  createProjectDataService,
  type LocationDesignDocument,
} from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../cli.js';
import {
  readRequiredJsonInput,
  requiredFlag,
  writeJson,
} from './command-io.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';

export async function runProductionDesignLocationCommand(options: {
  subcommand?: string;
  flags: {
    file?: string;
    location?: string;
    design?: string;
    active?: boolean;
    project?: string;
  };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number | null> {
  const service = createProjectDataService();
  const project = { homeDir: options.homeDir, projectName: options.flags.project };
  if (options.subcommand === 'context') {
    writeJson(options.io, await service.readLocationContext({
      ...project,
      locationId: requiredFlag(options.flags.location, '--location'),
    }));
    return 0;
  }
  if (options.subcommand === 'list') {
    writeJson(options.io, await service.listLocationDesigns({
      ...project,
      locationId: requiredFlag(options.flags.location, '--location'),
    }));
    return 0;
  }
  if (options.subcommand === 'show') {
    writeJson(options.io, await service.readLocationDesign({
      ...project,
      active: options.flags.active,
      locationId: options.flags.location,
      designId: options.flags.design,
    }));
    return 0;
  }
  if (options.subcommand === 'validate') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(
      filePath,
      'production-design location validate'
    );
    writeJson(options.io, await service.validateLocationDesign({
      ...project,
      document: document as LocationDesignDocument,
      filePath: filePath !== '-' ? filePath : undefined,
    }));
    return 0;
  }
  if (options.subcommand === 'write') {
    const filePath = requiredFlag(options.flags.file, '--file');
    const document = await readRequiredJsonInput(
      filePath,
      'production-design location write'
    );
    const report = await service.writeLocationDesign({
      ...project,
      document: document as LocationDesignDocument,
      filePath: filePath !== '-' ? filePath : undefined,
    });
    await appendStudioResourceChangedEvent({
      runtime: {
        homeDir: options.homeDir,
        json: options.json,
        io: options.io,
        projectDataService: service,
      },
      report,
      command: 'production-design location write',
    });
    writeJson(options.io, report);
    return 0;
  }
  if (options.subcommand === 'set-active') {
    const report = await service.setActiveLocationDesign({
      ...project,
      locationId: requiredFlag(options.flags.location, '--location'),
      designId: requiredFlag(options.flags.design, '--design'),
    });
    await appendStudioResourceChangedEvent({
      runtime: {
        homeDir: options.homeDir,
        json: options.json,
        io: options.io,
        projectDataService: service,
      },
      report,
      command: 'production-design location set-active',
    });
    writeJson(options.io, report);
    return 0;
  }
  return null;
}
