import type { SceneStoryboardImagesImportDocument } from '../../client/scene-beats/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readReceiptFile } from '../generation-jobs/import-files.js';
import { resolveImportedMediaSource } from '../generation-jobs/imports.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

type StoryboardBeat = SceneStoryboardImagesImportDocument['beats'][number];

/**
 * The storyboard list with each Beat's recorded job and receipt turned into
 * the provenance its image keeps, and the jobs the list imports from.
 */
export async function resolveSceneStoryboardSources(input: {
  session: DatabaseSession;
  files: ProjectFileStore;
  document: SceneStoryboardImagesImportDocument;
  providerCatalog: ProviderCatalog;
}): Promise<{ document: SceneStoryboardImagesImportDocument; jobIds: string[] }> {
  const jobIds: string[] = [];
  const beats: StoryboardBeat[] = [];
  for (const { job, receipt, ...beat } of input.document.beats) {
    if (job === undefined && receipt === undefined) {
      beats.push(beat);
      continue;
    }
    if (job === undefined || receipt === undefined) {
      throw new ProjectDataError(
        'CORE_GENERATION_STORYBOARD_ATTACHMENT_INVALID',
        `Beat ${beat.beatId} needs both its job and the receipt file of the job's provider reply.`,
      );
    }
    const resolved = await resolveImportedMediaSource({
      session: input.session,
      files: input.files,
      source: {
        ...(beat.generationProvenance === undefined ? {} : { generationProvenance: beat.generationProvenance }),
        generationJob: { jobId: job, receipt: await readReceiptFile(input.files, receipt) },
      },
      providerCatalog: input.providerCatalog,
    });
    jobIds.push(resolved.generationJobId!);
    beats.push({ ...beat, generationProvenance: resolved.generationProvenance! });
  }
  return { document: { ...input.document, beats }, jobIds };
}
