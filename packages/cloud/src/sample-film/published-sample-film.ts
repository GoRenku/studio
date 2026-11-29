import { StructuredError } from '@gorenku/studio-diagnostics';
import { SAMPLE_FILM_PROJECT_NAME } from '@gorenku/studio-core/server';
import type { ProjectDatabaseTemplate } from '../database/project-database-template.js';
import type { IndexedProjectEntry } from '../files/cloud-project-file-store.js';

/**
 * Where the sample film Renku Cloud publishes lives in the bucket, as
 * scripts/publish-sample-film.mjs writes it:
 * - `sample-film/latest.json`: `{ "version" }` of the release to place;
 * - `sample-film/<version>/template.json`: the release's database rows and
 *   file index (a `SampleFilmTemplate`);
 * - `sample-film/<version>/blobs/<uuid>`: its files, which every account's
 *   sample film names and none copies or releases.
 */
export const SAMPLE_FILM_KEY_PREFIX = 'sample-film/';
export const LATEST_SAMPLE_FILM_KEY = `${SAMPLE_FILM_KEY_PREFIX}latest.json`;

export function sampleFilmTemplateKey(version: string): string {
  return `${SAMPLE_FILM_KEY_PREFIX}${version}/template.json`;
}

export function sampleFilmBlobPrefix(version: string): string {
  return `${SAMPLE_FILM_KEY_PREFIX}${version}/blobs/`;
}

/** One published release of the sample film: its Project's database rows, exported from a local install, and its file index. */
export interface SampleFilmTemplate {
  version: string;
  projectName: string;
  database: ProjectDatabaseTemplate;
  files: IndexedProjectEntry[];
}

const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

function notPublished(message: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_SAMPLE_FILM_NOT_PUBLISHED',
    message,
    suggestion: 'Renku Cloud has no sample film yet. Publish one with packages/cloud/scripts/publish-sample-film.mjs.',
  });
}

function templateInvalid(version: string, problem: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_SAMPLE_FILM_TEMPLATE_INVALID',
    message: `The published sample film ${version} cannot be placed: ${problem}`,
    suggestion: 'Publish the sample film again with packages/cloud/scripts/publish-sample-film.mjs.',
  });
}

/** The version `sample-film/latest.json` names. */
export async function readPublishedSampleFilmVersion(bucket: R2Bucket): Promise<string> {
  const latest = await bucket.get(LATEST_SAMPLE_FILM_KEY);
  if (!latest) throw notPublished(`${LATEST_SAMPLE_FILM_KEY} is not in the bucket.`);
  const version = ((await latest.json().catch(() => null)) as { version?: unknown } | null)?.version;
  if (typeof version !== 'string' || !VERSION.test(version)) throw notPublished(`${LATEST_SAMPLE_FILM_KEY} names no version.`);
  return version;
}

function entryProblem(entry: Partial<Record<keyof Extract<IndexedProjectEntry, { kind: 'file' }>, unknown>> | null, blobPrefix: string): string | null {
  if (typeof entry?.path !== 'string' || !Number.isSafeInteger(entry.modifiedMs)) return 'an entry has no path or time';
  if (entry.kind === 'folder') return null;
  if (entry.kind !== 'file') return `${entry.path} is neither a file nor a folder`;
  if (typeof entry.blobKey !== 'string' || !entry.blobKey.startsWith(blobPrefix)) return `${entry.path} names a blob outside ${blobPrefix}`;
  if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256) || !Number.isSafeInteger(entry.size) || (entry.size as number) < 0) {
    return `${entry.path} has no SHA-256 or size`;
  }
  return null;
}

/** The release's template, with the shape the placement relies on. */
export async function readSampleFilmTemplate(bucket: R2Bucket, version: string): Promise<SampleFilmTemplate> {
  const stored = await bucket.get(sampleFilmTemplateKey(version));
  if (!stored) throw notPublished(`${sampleFilmTemplateKey(version)} is not in the bucket.`);
  const template = (await stored.json().catch(() => null)) as SampleFilmTemplate | null;
  if (template?.version !== version) throw templateInvalid(version, 'its template names another version.');
  if (template.projectName !== SAMPLE_FILM_PROJECT_NAME) throw templateInvalid(version, `its Project is ${String(template.projectName)}, not ${SAMPLE_FILM_PROJECT_NAME}.`);
  if (!Array.isArray(template.database?.tables) || !Array.isArray(template.database.finishingStatements)) {
    throw templateInvalid(version, 'its template has no database tables.');
  }
  if (!Array.isArray(template.files)) throw templateInvalid(version, 'its template has no file index.');
  for (const entry of template.files) {
    const problem = entryProblem(entry, sampleFilmBlobPrefix(version));
    if (problem) throw templateInvalid(version, `${problem}.`);
  }
  return template;
}
