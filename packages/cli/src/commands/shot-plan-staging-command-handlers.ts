import { shotPlanStagingSchema, type ShotPlanStaging } from '@gorenku/studio-core/client';
import { currentRenkuEdition, type RenkuEdition } from '@gorenku/studio-core/server';
import { readRequiredJsonInput } from './command-io.js';
import { parseExpectedVersionFlag } from './staging-document-flags.js';
import { recordStagingInBrowser } from './staging-recording/browser-recording.js';
import { recordStagingInChrome } from './staging-recording/chrome-recording.js';
import { requiredFlag, type CliCommandHandler } from './structured-command.js';
import type { ShotPlanCommandFlags, ShotPlanCommandRuntime } from './shot-plan-command-handlers.js';

/**
 * Where the recorder page runs: locally in Chrome in the background; in Renku
 * Cloud in the person's own browser, from the link the command prints.
 */
const STAGING_RECORDINGS: Record<RenkuEdition, typeof recordStagingInChrome | typeof recordStagingInBrowser> = {
  local: recordStagingInChrome,
  cloud: recordStagingInBrowser,
};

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
    run: ({ flags, runtime }) => STAGING_RECORDINGS[currentRenkuEdition()]({
      runtime,
      shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
    }),
  },
];
