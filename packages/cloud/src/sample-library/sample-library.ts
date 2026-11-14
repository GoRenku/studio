import { readAccountProjects } from '../storage/account-files.js';
import type { AccountScope } from '../storage/bucket-layout.js';
import type { SaveRecord } from '../storage/saves.js';

/**
 * The sample film's published releases live in storage as one project of this
 * reserved account, saved like any other project: each release is a save, the
 * newest is `latest`. Person accounts are random UUIDs, so this id is never one.
 * The operator publishes a release through the operator storage route.
 */
export const SAMPLE_LIBRARY_SCOPE: AccountScope = { accountId: 'renku-sample-library' };

/** The newest published sample film, or null when none is published yet. */
export async function readPublishedSampleFilm(env: Env): Promise<SaveRecord | null> {
  const projects = await readAccountProjects(env, SAMPLE_LIBRARY_SCOPE);
  const releases = projects.flatMap((project) => (project.latest ? [project.latest] : []));
  return releases.sort((left, right) => right.saveId.localeCompare(left.saveId))[0] ?? null;
}
