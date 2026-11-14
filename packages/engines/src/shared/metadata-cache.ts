import { createHash } from 'node:crypto';
import { EngineError } from './errors.js';
import type {
  CachedProviderMetadata,
  ProviderMetadataCache,
  ProviderMetadataCacheKey,
} from '../media/contracts.js';
import { isJsonValue, isUnknownObject } from './json-object.js';

export function createMemoryProviderMetadataCache(): ProviderMetadataCache {
  const entries = new Map<string, CachedProviderMetadata>();
  return {
    async read(key) {
      const entry = entries.get(serializeCacheKey(key));
      return entry ? structuredClone(entry) : null;
    },
    async write(key, entry) {
      entries.set(serializeCacheKey(key), structuredClone(entry));
    },
    async remove(key) {
      entries.delete(serializeCacheKey(key));
    },
  };
}

/**
 * Where a metadata cache keeps its entries: one text document per entry,
 * named by the SHA-256 of its cache key as lowercase hex. The runtime that
 * composes the cache owns where the documents live.
 */
export interface ProviderMetadataDocuments {
  read(entryKey: string): Promise<string | null>;
  write(entryKey: string, text: string): Promise<void>;
  remove(entryKey: string): Promise<void>;
}

/** A metadata cache over documents; an entry that is not a cached response is discarded on read. */
export function createDocumentProviderMetadataCache(
  documents: ProviderMetadataDocuments,
): ProviderMetadataCache {
  return {
    async read(key) {
      const text = await documents.read(cacheEntryKey(key));
      if (text === null) {
        return null;
      }
      const value = parseJson(text);
      if (isCachedProviderMetadata(value)) {
        return value;
      }
      await documents.remove(cacheEntryKey(key));
      return null;
    },
    async write(key, entry) {
      try {
        await documents.write(cacheEntryKey(key), JSON.stringify(entry));
      } catch (error) {
        throw isPermissionDenied(error) ? cacheUnwritable(key, error) : error;
      }
    },
    async remove(key) {
      await documents.remove(cacheEntryKey(key));
    },
  };
}

export function serializeCacheKey(key: ProviderMetadataCacheKey): string {
  return JSON.stringify([
    key.provider,
    key.model,
    key.url,
    key.contractVersion ?? null,
  ]);
}

function cacheEntryKey(key: ProviderMetadataCacheKey): string {
  return createHash('sha256').update(serializeCacheKey(key)).digest('hex');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function isCachedProviderMetadata(value: unknown): value is CachedProviderMetadata {
  return isUnknownObject(value)
    && (typeof value.body === 'string' || isJsonValue(value.body))
    && typeof value.fetchedAt === 'string';
}

/** The runtime may not write where it keeps the documents, such as a Codex sandbox's writable folders. */
function cacheUnwritable(key: ProviderMetadataCacheKey, cause: unknown): EngineError {
  return new EngineError(
    'ENGINE_METADATA_CACHE_UNWRITABLE',
    'Renku cannot save provider data: writing where Renku keeps it is not permitted.',
    { provider: key.provider, model: key.model, cause },
  );
}

function isPermissionDenied(error: unknown): boolean {
  return isUnknownObject(error) && (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EROFS');
}
