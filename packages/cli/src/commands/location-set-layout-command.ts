import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { locationSetLayoutSchema, type LocationSetLayout } from '@gorenku/studio-core/client';
import { createProjectDataService } from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../cli.js';
import { readRequiredJsonInput, requiredFlag, writeJson } from './command-io.js';
import { parseExpectedVersionFlag } from './staging-document-flags.js';
import { appendStudioResourceChangedEvent } from './studio-resource-event-command.js';

/** `renku location set-layout <schema|show|write>` */
export async function runLocationSetLayoutCommand(options: {
  subcommand: string | undefined;
  flags: { file?: string; location?: string; project?: string; expectedVersion?: string };
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}): Promise<number> {
  const service = createProjectDataService();
  const target = () => ({
    homeDir: options.homeDir,
    projectName: options.flags.project,
    locationId: requiredFlag(options.flags.location, '--location'),
  });
  switch (options.subcommand) {
    case 'schema':
      writeJson(options.io, { setLayout: locationSetLayoutSchema });
      return 0;
    case 'show':
      writeJson(options.io, await service.readLocationSetLayout(target()));
      return 0;
    case 'write': {
      const layout = await readRequiredJsonInput(options.flags.file, 'location set-layout write') as LocationSetLayout;
      const report = await service.writeLocationSetLayout({
        ...target(),
        expectedVersion: parseExpectedVersionFlag(options.flags.expectedVersion),
        layout,
        ...(options.flags.file && options.flags.file !== '-' ? { filePath: options.flags.file } : {}),
      });
      await appendStudioResourceChangedEvent({
        runtime: { projectName: options.flags.project, homeDir: options.homeDir, json: options.json, io: options.io, projectDataService: service },
        report,
        command: 'location set-layout write',
      });
      writeJson(options.io, report);
      return 0;
    }
    default:
      throw new StructuredError({
        code: 'CLI101',
        message: 'Unknown location set-layout command.',
        issues: [createDiagnosticError('CLI101', 'Unknown location set-layout command.', { path: ['location', 'set-layout', options.subcommand ?? ''] }, 'Use schema, show, or write.')],
        suggestion: 'Use a supported location set-layout command.',
      });
  }
}
