import {
  currentCoreHost,
  providerMetadataDocumentName,
  resolveRenkuProviderCredential,
  type ProviderCatalog,
} from '@gorenku/studio-core/server';
import {
  createDocumentProviderMetadataCache,
  type ProviderCatalogContext,
  type ProviderExecutionContext,
} from '@gorenku/studio-engines';
import { StructuredError } from '@gorenku/studio-diagnostics';

const REQUEST_TIMEOUT_MS = 30_000;
const OPERATION_TIMEOUT_MS = 30 * 60_000;

export interface ProviderContextInput {
  provider: string;
  providerCatalog: ProviderCatalog;
  homeDir?: string;
  signal: AbortSignal;
}

export interface ProviderExecutionContextInput extends ProviderContextInput {
  outputDirectory: string;
  /** The providers the media engine runs; a provider Renku keeps a key for that the engine does not run is refused. */
  providerIds: readonly string[];
}

/**
 * The context for schema, validation, estimates, previews and prices. It needs
 * no key: the saved key, when there is one, goes with it for the catalogs a
 * provider serves only to key holders, and Engines says clearly when such a
 * read has none.
 */
export async function createCatalogContext(input: ProviderContextInput): Promise<ProviderCatalogContext> {
  const credential = await resolveRenkuProviderCredential(input.provider, {
    homeDir: input.homeDir,
    providerCatalog: input.providerCatalog,
  });
  return { ...(credential ? { credential } : {}), ...providerRuntime(input) };
}

/** The context for generation and recovery, which always run with the provider key. */
export async function createExecutionContext(input: ProviderExecutionContextInput): Promise<ProviderExecutionContext> {
  const descriptor = input.providerCatalog.find((entry) => entry.id === input.provider);
  if (!descriptor || !input.providerIds.includes(input.provider)) {
    throw new StructuredError({
      code: 'ENGINE_PROVIDER_UNSUPPORTED',
      message: `Provider is not available through generation execute: ${input.provider}.`,
    });
  }
  const credential = await resolveRenkuProviderCredential(input.provider, {
    homeDir: input.homeDir,
    providerCatalog: input.providerCatalog,
  });
  if (!credential) {
    throw new StructuredError({
      code: 'PROVIDER_CREDENTIALS004',
      message: `${descriptor.label} credentials are not configured.`,
      suggestion: `Configure ${descriptor.environmentVariable} in Renku Settings and try again.`,
    });
  }
  return {
    credential,
    ...providerRuntime(input),
    outputDirectory: input.outputDirectory,
  };
}

function providerRuntime(input: ProviderContextInput) {
  return {
    metadataCache: accountProviderMetadataCache(input.homeDir),
    fetch: globalThis.fetch,
    signal: input.signal,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    operationTimeoutMs: OPERATION_TIMEOUT_MS,
  };
}

/** Provider catalog entries Renku keeps, such as recorded prices and schemas, are the account's documents. */
function accountProviderMetadataCache(homeDir: string | undefined) {
  const account = currentCoreHost().account({ homeDir });
  return createDocumentProviderMetadataCache({
    read: async (entryKey) => await account.readDocument(providerMetadataDocumentName(entryKey)),
    write: async (entryKey, text) => await account.writeDocument(providerMetadataDocumentName(entryKey), text),
    remove: async (entryKey) => await account.removeDocument(providerMetadataDocumentName(entryKey)),
  });
}
