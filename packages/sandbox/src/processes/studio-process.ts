import { createProviderAvailabilityReader, resolveStudioProductLayout } from '@gorenku/studio-cli/runtime-composition';
import { startMovieStudioServer, type MovieStudioServerInstance } from '@gorenku/studio/server';

/** Studio's port inside the container; the front door forwards signed-in browser traffic here. */
export const STUDIO_PORT = 5173;

/**
 * Today's Studio server, listening on every container interface so the front
 * door can reach it, with the cloud edition's provider availability, composed
 * as the CLI composes it.
 */
export async function startStudioProcess(options: { log: (message: string) => void }): Promise<MovieStudioServerInstance> {
  return await startMovieStudioServer({
    distPath: resolveStudioProductLayout().webAssetFiles,
    edition: 'cloud',
    providerAvailability: createProviderAvailabilityReader(),
    host: '0.0.0.0',
    port: STUDIO_PORT,
    log: options.log,
  });
}
