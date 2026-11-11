import { WorkerEntrypoint } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { SAMPLE_FILM_MIRROR_PATH, serveSampleFilmArchive, serveSampleFilmRelease } from './sample-film-mirror.js';

/** The host name the sandbox uses for the few Internet downloads Renku makes; the sandbox itself has no Internet. */
export const DOWNLOADS_API_HOST = 'downloads.renku.internal';

const SAMPLE_FILM_ARCHIVE = new RegExp(`^${SAMPLE_FILM_MIRROR_PATH}/releases/download/(?<tag>[^/]+)/(?<name>[^/]+)$`);

/** Reached only from a sandbox through outbound interception. */
export class DownloadsApi extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    return await handleDownloadsRequest(request, fetch);
  }
}

export async function handleDownloadsRequest(request: Request, fetcher: typeof fetch): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname !== DOWNLOADS_API_HOST || request.method !== 'GET') {
    return unknownEndpoint(request.method, url.pathname);
  }
  const archive = SAMPLE_FILM_ARCHIVE.exec(url.pathname);
  try {
    if (url.pathname === `${SAMPLE_FILM_MIRROR_PATH}/releases/latest`) {
      return await serveSampleFilmRelease(url.origin, fetcher);
    }
    if (archive?.groups) {
      return await serveSampleFilmArchive(archive.groups.tag!, archive.groups.name!, fetcher);
    }
  } catch (error) {
    return errorResponse(502, new StructuredError({
      code: 'FRONT_DOOR_SAMPLE_FILM_UNAVAILABLE',
      message: `GitHub could not be reached: ${error instanceof Error ? error.message : String(error)}`,
      suggestion: 'Try again in a moment.',
    }));
  }
  return unknownEndpoint(request.method, url.pathname);
}

function unknownEndpoint(method: string, pathname: string): Response {
  return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_DOWNLOADS_ENDPOINT_UNKNOWN', message: `No downloads endpoint for ${method} ${pathname}.` }));
}
