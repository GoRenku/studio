import { shotPlanStagingSchema, type ShotPlanStaging } from '@gorenku/studio-core/client';
import { readRequiredJsonInput } from './command-io.js';
import { parseExpectedVersionFlag } from './staging-document-flags.js';
import { recordStagingInChrome } from './staging-recording/chrome-recording.js';
import { requiredFlag, type CliCommandHandler } from './structured-command.js';
import type { ShotPlanCommandFlags, ShotPlanCommandRuntime } from './shot-plan-command-handlers.js';

export const shotPlanStagingCommandHandlers: readonly CliCommandHandler<ShotPlanCommandFlags, ShotPlanCommandRuntime>[] = [
  {
    path: ['staging', 'schema'],
    run: async () => ({ staging: shotPlanStagingSchema }),
  },
  {
    path: ['staging', 'show'],
    run: ({ flags, runtime }) => runtime.projectDataService.readShotPlanStaging({
      projectName: runtime.projectName,
      homeDir: runtime.homeDir,
      shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
    }),
  },
  {
    path: ['staging', 'write'],
    async run({ flags, runtime }) {
      const staging = await readRequiredJsonInput(flags.file, 'shot-plan staging write') as ShotPlanStaging;
      return runtime.projectDataService.writeShotPlanStaging({
        projectName: runtime.projectName,
        homeDir: runtime.homeDir,
        shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
        expectedVersion: parseExpectedVersionFlag(flags.expectedVersion),
        staging,
        ...(flags.file && flags.file !== '-' ? { filePath: flags.file } : {}),
      });
    },
  },
  {
    path: ['staging', 'record'],
    run: ({ flags, runtime }) => recordStagingInChrome({
      runtime,
      shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
    }),
  },
];
