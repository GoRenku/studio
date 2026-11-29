import type { MediaPurpose } from '@gorenku/studio-core/client';
import type { DialogueTurnRange } from '@gorenku/studio-core/client';
import { parseMediaTargetText } from '@gorenku/studio-core/server';
import { appendStudioResourceChangedEvent } from '../studio-resource-event-command.js';
import { readGenerationJobImport } from '../generation-job-import-flags.js';
import { readProvenance } from '../media-import-documents.js';
import { requiredFlag } from '../structured-command.js';
import type { MediaImportCommandInput } from './command.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

export async function importGenerationMedia(input: MediaImportCommandInput & {
  purpose: Exclude<MediaPurpose, 'scene.storyboard-sheet'>;
  turnRange?: DialogueTurnRange;
}) {
  const { flags, runtime, purpose } = input;
  const assetFileMetadata = assetFileMetadataFromFlags(flags);
  const report = await runtime.projectDataService.attachGenerationMedia({
    projectName: runtime.projectName,
    homeDir: runtime.homeDir,
    providerCatalog: resolveProviderCatalog(runtime.providerCatalog),
    purpose,
    target: flags.clip && flags.target === undefined ? undefined : parseMediaTargetText(
      purpose,
      requiredFlag(flags.target, '--target'),
    ),
    sourceProjectRelativePath: requiredFlag(flags.source, '--source'),
    title: flags.title,
    ...(assetFileMetadata ? { assetFileMetadata } : {}),
    select: flags.select,
    clipId: flags.clip,
    takeTitle: flags.takeTitle,
    sourceTakeId: flags.sourceTake,
    ...(flags.castingModel ? { castingModelKey: flags.castingModel } : {}),
    ...(flags.previsRevision !== undefined ? { previsRevisionId: flags.previsRevision } : {}),
    ...(input.turnRange ? { turnRange: input.turnRange } : {}),
    ...await generationSourceFromFlags(flags),
  });
  await appendStudioResourceChangedEvent({
    runtime,
    report,
    command: 'media import',
  });
  return report;
}

/** The imported file's provenance file, or its recorded job with the receipt file; Core refuses both at once. */
async function generationSourceFromFlags(flags: MediaImportCommandInput['flags']) {
  const generationJob = await readGenerationJobImport(flags);
  return {
    ...(flags.provenance ? { generationProvenance: await readProvenance(flags.provenance) } : {}),
    ...(generationJob ? { generationJob } : {}),
  };
}

function assetFileMetadataFromFlags(flags: MediaImportCommandInput['flags']) {
  if (
    flags.summary === undefined
    && flags.referenceName === undefined
    && flags.tag === undefined
  ) {
    return undefined;
  }
  return {
    ...(flags.summary !== undefined ? { oneLineSummary: flags.summary } : {}),
    ...(flags.referenceName !== undefined
      ? { referenceName: flags.referenceName }
      : {}),
    ...(flags.tag !== undefined ? { tags: flags.tag } : {}),
  };
}
