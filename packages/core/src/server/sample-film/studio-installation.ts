import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectDataError } from '../../client/diagnostics.js';
import type { SampleFilm, SampleFilmInstallation } from '../../client/index.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import {
  completeSampleFilmInstallation,
  isSampleFilmInLibrary,
  prepareSampleFilmInstallation,
  sampleFilmArchiveBytes,
  type SampleFilmInstallationOptions,
} from './install-sample-film.js';
import { recordTelemetryEvent } from '../telemetry/service.js';
import { sampleFilmFailureCode, sampleFilmInstallationFailedError } from './sample-film-errors.js';
import { SAMPLE_FILM_PROJECT_NAME } from './sample-film-release.js';

export interface StudioSampleFilmInstallation {
  read: (input: RenkuConfigPathOptions) => Promise<SampleFilm>;
  start: (input: RenkuConfigPathOptions) => Promise<SampleFilm>;
}

/**
 * One sample film attempt per Studio server process. Preflight errors are
 * thrown to the caller and leave the state unchanged; later failures are
 * reported as the `failed` state. In Renku Cloud, where one process serves
 * many accounts, nothing is kept in the process: the sample is placed while
 * the start waits, and the account's library says whether it is there.
 */
export function createStudioSampleFilmInstallation(
  options: SampleFilmInstallationOptions
): StudioSampleFilmInstallation {
  let archiveBytes: number | null = null;
  let installation: SampleFilmInstallation = { state: 'idle' };
  let preflight: Promise<unknown> | null = null;
  let running = false;

  const read = async (input: RenkuConfigPathOptions): Promise<SampleFilm> => {
    if (currentCoreHost().sampleFilm.kind === 'placement') {
      return await readPlacedSampleFilm(input);
    }
    return { archiveBytes, inLibrary: await isSampleFilmInLibrary(input), installation };
  };

  const start = async (input: RenkuConfigPathOptions): Promise<SampleFilm> => {
    if (currentCoreHost().sampleFilm.kind === 'placement') {
      const preparation = await prepareSampleFilmInstallation(input, options);
      if (preparation.target === 'absent') {
        await completeSampleFilmInstallation(preparation, options, () => {});
      }
      return await readPlacedSampleFilm(input);
    }
    if (running) {
      return await read(input);
    }
    if (preflight) {
      await preflight.catch(() => {});
      return await read(input);
    }

    const pending = prepareSampleFilmInstallation(input, options);
    preflight = pending;
    let preparation: Awaited<typeof pending>;
    try {
      preparation = await pending;
    } finally {
      preflight = null;
    }

    if (preparation.target === 'project') {
      installation = { state: 'ready', projectName: SAMPLE_FILM_PROJECT_NAME };
      return await read(input);
    }

    archiveBytes = sampleFilmArchiveBytes(preparation);
    running = true;
    installation = { state: 'downloading', receivedBytes: 0 };
    void recordTelemetryEvent({ name: 'sample_film_download_started' }, input);
    void completeSampleFilmInstallation(preparation, options, (progress) => {
      installation = progress;
    })
      .then((report) => {
        installation = { state: 'ready', projectName: report.projectName };
        void recordTelemetryEvent({ name: 'sample_film_download_finished', result: 'installed' }, input);
      })
      .catch((error: unknown) => {
        installation = { state: 'failed', error: serializeInstallationError(error) };
        void recordTelemetryEvent(
          { name: 'sample_film_download_finished', result: 'failed', errorCode: sampleFilmFailureCode(error) },
          input
        );
      })
      .finally(() => {
        running = false;
      });
    return await read(input);
  };

  return { read, start };
}

/** A placed sample film's state, from the account's library alone. */
async function readPlacedSampleFilm(input: RenkuConfigPathOptions): Promise<SampleFilm> {
  const inLibrary = await isSampleFilmInLibrary(input);
  return {
    archiveBytes: null,
    inLibrary,
    installation: inLibrary ? { state: 'ready', projectName: SAMPLE_FILM_PROJECT_NAME } : { state: 'idle' },
  };
}

function serializeInstallationError(error: unknown): ProjectDataError {
  const structured = isStructuredError(error) ? error : sampleFilmInstallationFailedError(error);
  return {
    code: structured.code,
    message: structured.message,
    issues: structured.issues,
    suggestion: structured.suggestion,
  };
}

const studioSampleFilmInstallation = createStudioSampleFilmInstallation({});

export function readSampleFilm(input: RenkuConfigPathOptions): Promise<SampleFilm> {
  return studioSampleFilmInstallation.read(input);
}

export function startSampleFilmInstallation(input: RenkuConfigPathOptions): Promise<SampleFilm> {
  return studioSampleFilmInstallation.start(input);
}
