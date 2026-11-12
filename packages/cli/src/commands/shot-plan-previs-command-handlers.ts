import { requiredFlag, type CliCommandHandler } from './structured-command.js';
import type { ShotPlanCommandFlags, ShotPlanCommandRuntime } from './shot-plan-command-handlers.js';

export const shotPlanPrevisCommandHandlers: readonly CliCommandHandler<ShotPlanCommandFlags, ShotPlanCommandRuntime>[] = [
  {
    path: ['previs', 'show'],
    run: ({ flags, runtime }) => runtime.projectDataService.readShotPlanPrevis({
      projectName: runtime.projectName,
      homeDir: runtime.homeDir,
      shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
      revision: flags.revision,
    }),
  },
  {
    path: ['previs', 'register'],
    run: ({ flags, runtime }) => runtime.projectDataService.registerShotPlanPrevis({
      projectName: runtime.projectName,
      homeDir: runtime.homeDir,
      shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
      sourceDirectory: requiredFlag(flags.sourceDirectory, '--source-directory'),
      renderPath: requiredFlag(flags.render, '--render'),
      title: flags.title,
    }),
  },
];
