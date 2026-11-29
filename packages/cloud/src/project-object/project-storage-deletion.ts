import { listAllObjects } from '../files/bucket-listing.js';
import { projectBlobPrefix } from '../files/project-blob-keys.js';
import type { ProjectIdentity } from './project-identity.js';

/** R2 deletes at most this many keys in one call. */
const KEYS_PER_DELETE = 1000;

/** Deletes everything a Project holds: its blobs in R2, then the object's SQLite storage (database, file index, identity). */
export async function deleteProjectStorage(input: { storage: DurableObjectStorage; bucket: R2Bucket; identity: ProjectIdentity }): Promise<void> {
  const { objects } = await listAllObjects(input.bucket, { prefix: projectBlobPrefix(input.identity) });
  const keys = objects.map((object) => object.key);
  for (let index = 0; index < keys.length; index += KEYS_PER_DELETE) {
    await input.bucket.delete(keys.slice(index, index + KEYS_PER_DELETE));
  }
  await input.storage.deleteAll();
}
