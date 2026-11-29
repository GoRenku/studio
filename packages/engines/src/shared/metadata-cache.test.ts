import { describe, expect, it } from 'vitest';
import { createDocumentProviderMetadataCache, createMemoryProviderMetadataCache } from './metadata-cache.js';

const key = { provider: 'atlas', model: 'image-v1', url: 'https://atlas.invalid/schema' };
const entry = { body: { type: 'object' }, fetchedAt: '2026-08-24T00:00:00.000Z', etag: 'schema-1' };

describe('provider metadata caches', () => {
  it('reads, overwrites, and removes memory entries without exposing mutable state', async () => {
    const cache = createMemoryProviderMetadataCache();
    await cache.write(key, entry);
    const first = await cache.read(key);
    (first!.body as { type: string }).type = 'changed';
    expect(await cache.read(key)).toEqual(entry);
    await cache.remove(key);
    expect(await cache.read(key)).toBeNull();
  });

  it('keeps each entry as one document named by its key\'s SHA-256, and discards a document that is not an entry', async () => {
    const documents = new Map<string, string>();
    const cache = createDocumentProviderMetadataCache({
      read: async (entryKey) => documents.get(entryKey) ?? null,
      write: async (entryKey, text) => void documents.set(entryKey, text),
      remove: async (entryKey) => void documents.delete(entryKey),
    });
    await cache.write(key, entry);
    expect(await cache.read(key)).toEqual(entry);
    const [entryKey] = documents.keys();
    expect(entryKey).toMatch(/^[a-f0-9]{64}$/);
    documents.set(entryKey!, '{');
    expect(await cache.read(key)).toBeNull();
    expect(documents.size).toBe(0);
  });

  it('reports documents it may not write as a structured error', async () => {
    const denied = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    const cache = createDocumentProviderMetadataCache({ read: async () => null, write: async () => { throw denied; }, remove: async () => {} });
    await expect(cache.write(key, entry)).rejects.toMatchObject({ code: 'ENGINE_METADATA_CACHE_UNWRITABLE', provider: 'atlas', model: 'image-v1' });
  });
});
