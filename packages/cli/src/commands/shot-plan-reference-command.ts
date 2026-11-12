import type { ImportShotPlanReferenceInput } from '@gorenku/studio-core/client';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { readJsonInput } from './command-io.js';
import { requiredFlag, type CliCommandHandler } from './structured-command.js';
import type { ShotPlanCommandFlags, ShotPlanCommandRuntime } from './shot-plan-command-handlers.js';

export const shotPlanReferenceCommandHandlers: readonly CliCommandHandler<ShotPlanCommandFlags, ShotPlanCommandRuntime>[] = [
  {
    path: ['reference', 'import'],
    run: ({ flags, runtime }) => flags.file === undefined
      ? runtime.projectDataService.importShotPlanReference({
          projectName: runtime.projectName,
          homeDir: runtime.homeDir,
          shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
          previsRevisionId: flags.previsRevision,
          sourceProjectRelativePath: requiredFlag(flags.source, '--source'),
          mediaKind: requiredFlag(flags.mediaKind, '--media-kind') as ImportShotPlanReferenceInput['mediaKind'],
          title: requiredFlag(flags.title, '--title'),
          summary: flags.summary,
        })
      : importReferenceList(flags, runtime, flags.file),
  },
];

/** `--file <shotPlanReferenceImportList>`: every reference of the list, or none. */
async function importReferenceList(flags: ShotPlanCommandFlags, runtime: ShotPlanCommandRuntime, file: string) {
  const itemFlags = [flags.previsRevision, flags.source, flags.mediaKind, flags.title, flags.summary];
  if (itemFlags.some((value) => value !== undefined)) {
    throw new StructuredError({
      code: 'CLI_SHOT_PLAN_REFERENCE_FLAGS_INVALID',
      message: 'Use --file alone for a reference list, or --source with --media-kind and --title for one reference.',
    });
  }
  return runtime.projectDataService.importShotPlanReferences({
    projectName: runtime.projectName,
    homeDir: runtime.homeDir,
    shotPlanId: requiredFlag(flags.shotPlan, '--shot-plan'),
    document: await readJsonInput(file),
  });
}
