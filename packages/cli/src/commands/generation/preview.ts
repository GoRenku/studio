import { StructuredError } from '@gorenku/studio-diagnostics';
import { notifyStudioGenerationPreviews } from '@gorenku/studio-core/server';
import type { GenerationCommandInput } from './command.js';
import type { StudioGenerationPreviewDelivery, StudioGenerationPreviewsNotification } from '@gorenku/studio-core/server';
import type { MediaGenerationPreviewResource } from '@gorenku/studio-core/client';
import { estimateGenerationDocument } from './estimate.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

export async function showGenerationPreview(input: GenerationCommandInput) {
  const files = flagValues(input.flags.file);
  if (files.length === 0) {
    throw new StructuredError({ code: 'CLI001', message: 'Missing required flag: --file.' });
  }
  const projectRef = await input.runtime.projectDataService.resolveStudioProjectRef({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
  });
  const previews = await Promise.all(files.map(async (documentPath) => withEstimate(input, documentPath,
    await input.runtime.projectDataService.readMediaGenerationPreview({
      projectName: projectRef.name,
      homeDir: input.runtime.homeDir,
      documentPath,
      providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
    }),
  )));
  const delivery = await deliverGenerationPreviews(input.runtime.homeDir, {
    projectRef,
    previews,
    source: { kind: 'cli', command: 'generation preview show' },
  });
  return {
    valid: true,
    requestCount: previews.length,
    previews,
    studio: { delivery },
  };
}

async function withEstimate(
  input: GenerationCommandInput,
  documentPath: string,
  preview: MediaGenerationPreviewResource,
): Promise<MediaGenerationPreviewResource> {
  const read = await input.runtime.projectDataService.readMediaGenerationReview({
    projectName: input.runtime.projectName,
    homeDir: input.runtime.homeDir,
    documentPath,
    providerCatalog: resolveProviderCatalog(input.runtime.providerCatalog),
  });
  return { ...preview, estimate: await estimateGenerationDocument(input, read) };
}

/** Studio's answer: `delivered` to an open tab on the project, or `waiting` until a tab opens it. */
export async function deliverGenerationPreviews(
  homeDir: string | undefined,
  notification: StudioGenerationPreviewsNotification,
): Promise<StudioGenerationPreviewDelivery> {
  const delivery = await notifyStudioGenerationPreviews({
    homeDir,
    notification,
  });
  if (delivery.status !== 'delivered' && delivery.status !== 'waiting') {
    throw new StructuredError({
      code: 'CLI144',
      message: delivery.status === 'deliveryFailed'
        ? delivery.detail
        : 'Studio is not available to show the generation preview.',
      suggestion: 'Start Studio for the Project and retry.',
    });
  }
  return delivery.status;
}

function flagValues(value: string | string[] | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}
