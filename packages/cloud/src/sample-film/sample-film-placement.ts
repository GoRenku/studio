import { SAMPLE_FILM_PROJECT_NAME, type PlacedSampleFilm, type ProjectSummary } from '@gorenku/studio-core/server';
import type { AccountRuntime } from '../account-object/account-runtime.js';
import { openNewProjectObject } from '../account-object/project-creation.js';
import type { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import { projectDatabaseNotFound } from '../database/database-host-errors.js';
import { writeProjectDatabaseTemplate } from '../database/project-database-template.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { readPublishedSampleFilmVersion, readSampleFilmTemplate } from './published-sample-film.js';

/**
 * Places the published sample film in the account, in the AccountObject:
 * a new Project of the sample's name, whose ProjectObject loads the release.
 * The library has it at once; one placement runs at a time, and a start
 * while one runs waits for it. A placement that fails leaves no Project.
 */
export async function placeSampleFilmInAccount(runtime: AccountRuntime, env: Env): Promise<PlacedSampleFilm> {
  const running = runtime.sampleFilmPlacement.running;
  if (running) {
    await running.catch(() => undefined);
  }
  if (runtime.registry.resolve(SAMPLE_FILM_PROJECT_NAME)) return { outcome: 'alreadyInLibrary', version: null };
  const placing = placeNewSampleFilm(runtime, env);
  runtime.sampleFilmPlacement.running = placing;
  try {
    return await placing;
  } finally {
    if (runtime.sampleFilmPlacement.running === placing) runtime.sampleFilmPlacement.running = null;
  }
}

async function placeNewSampleFilm(runtime: AccountRuntime, env: Env): Promise<PlacedSampleFilm> {
  const version = await readPublishedSampleFilmVersion(env.RENKU_BUCKET);
  const created = await openNewProjectObject(runtime, env, SAMPLE_FILM_PROJECT_NAME);
  try {
    const summary = await unwrapRpc(created.project.placeSampleFilm(version));
    runtime.registry.recordSummary(created.projectId, summary);
  } catch (error) {
    await created.forget();
    throw error;
  }
  return { outcome: 'installed', version };
}

/**
 * Loads a published release into this ProjectObject, which holds the new
 * sample Project: the release's rows and its file index, whose files name the
 * shared release blobs, in one transaction; then the bundled migrations newer
 * than the release. Answers the library summary.
 */
export async function placePublishedSampleFilm(input: { databaseHost: DurableProjectDatabaseHost; bucket: R2Bucket; version: string }): Promise<ProjectSummary> {
  const template = await readSampleFilmTemplate(input.bucket, input.version);
  await input.databaseHost.createProjectFromRows((storage) => {
    writeProjectDatabaseTemplate(storage, template.database);
    input.databaseHost.files.indexNewProject(template.files);
  });
  const summary = input.databaseHost.readLibrarySummary();
  if (!summary) throw projectDatabaseNotFound(SAMPLE_FILM_PROJECT_NAME);
  return summary;
}
