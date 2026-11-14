import { readRenkuEdition } from '../edition.js';
import { ProjectDataError } from '../project-data-error.js';

/** Renku Cloud names, for every process it starts, the address that places the sample film. */
export const SAMPLE_FILM_PLACEMENT_URL_ENV = 'RENKU_SAMPLE_FILM_PLACEMENT_URL';

/**
 * In Renku Cloud the sample film is never downloaded: it is placed in the
 * account from storage, where its files already are. Null on a person's own
 * computer, which downloads it from GitHub.
 */
export function readSampleFilmPlacementUrl(environment: Readonly<Record<string, string | undefined>> = process.env): string | null {
  if (readRenkuEdition(environment.RENKU_EDITION) !== 'cloud') {
    return null;
  }
  const url = environment[SAMPLE_FILM_PLACEMENT_URL_ENV];
  if (!url) {
    throw new ProjectDataError(
      'SAMPLE_FILM_PLACEMENT_URL_MISSING',
      `Renku Cloud has no sample film placement: ${SAMPLE_FILM_PLACEMENT_URL_ENV} is not set.`,
      { suggestion: `The Renku Cloud sandbox sets ${SAMPLE_FILM_PLACEMENT_URL_ENV} for every process it starts; open the sample film from Renku Cloud.` }
    );
  }
  return url;
}

/** Asks Renku Cloud to place the sample film; when it answers, the sample folder holds its database and files. */
export async function placeSampleFilm(url: string, fetcher: typeof fetch): Promise<void> {
  let response: Response;
  try {
    response = await fetcher(url, { method: 'POST' });
  } catch (error) {
    throw new ProjectDataError(
      'SAMPLE_FILM_PLACEMENT_FAILED',
      `Renku Cloud could not place the sample film: ${error instanceof Error ? error.message : String(error)}`,
      { suggestion: 'Try again in a moment.' }
    );
  }
  if (response.ok) {
    return;
  }
  const failure = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string; suggestion?: string } } | null;
  throw new ProjectDataError(
    failure?.error?.code ?? 'SAMPLE_FILM_PLACEMENT_FAILED',
    failure?.error?.message ?? `Renku Cloud answered the sample film placement with HTTP ${response.status}.`,
    { suggestion: failure?.error?.suggestion ?? 'Try again in a moment.' }
  );
}
