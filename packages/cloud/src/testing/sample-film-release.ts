// Node test stand-in for scripts/publish-sample-film.mjs: a small sample film made with Core,
// its database exported, and put into the bucket with its files as shared release blobs.
import { createHash } from 'node:crypto';
import { contentTypeForProjectFile, SAMPLE_FILM_PROJECT_NAME, type ProjectRelativePath } from '@gorenku/studio-core/server';
import type { IndexedProjectEntry } from '../files/cloud-project-file-store.js';
import { LATEST_SAMPLE_FILM_KEY, sampleFilmBlobPrefix, sampleFilmTemplateKey, type SampleFilmTemplate } from '../sample-film/published-sample-film.js';
import type { MemoryBucket } from './memory-bucket.js';
import { createTestProjectDatabase } from './test-project-database.js';

/** Publishes a sample film titled Basilica with `files`, as release `version`, and names it the latest. */
export async function publishTestSampleFilm(bucket: MemoryBucket, files: Record<string, string>, version = '1.0.0'): Promise<SampleFilmTemplate> {
  const database = await createTestProjectDatabase(SAMPLE_FILM_PROJECT_NAME, 'Basilica');
  const entries: IndexedProjectEntry[] = [];
  for (const [path, text] of Object.entries(files)) {
    const bytes = new TextEncoder().encode(text);
    const blobKey = `${sampleFilmBlobPrefix(version)}${crypto.randomUUID()}`;
    await bucket.put(blobKey, bytes, { httpMetadata: { contentType: contentTypeForProjectFile(path as ProjectRelativePath) } });
    entries.push({ kind: 'file', path, modifiedMs: 1_700_000_000_000, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'), blobKey });
  }
  const published: SampleFilmTemplate = { version, projectName: SAMPLE_FILM_PROJECT_NAME, database, files: entries };
  await bucket.put(sampleFilmTemplateKey(version), JSON.stringify(published));
  await bucket.put(LATEST_SAMPLE_FILM_KEY, JSON.stringify({ version }));
  return published;
}
