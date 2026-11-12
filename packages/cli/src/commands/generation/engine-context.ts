import path from 'node:path';
import {
  findProviderCredentialDescriptor,
  resolveRenkuStateDir,
  resolveRenkuProviderCredential,
  type ProviderCredentialId,
} from '@gorenku/studio-core/server';
import {
  createFileSystemProviderMetadataCache,
  type ProviderCatalogContext,
  type ProviderExecutionContext,
} from '@gorenku/studio-engines';
import { StructuredError } from '@gorenku/studio-diagnostics';

const REQUEST_TIMEOUT_MS = 30_000;
const OPERATION_TIMEOUT_MS = 30 * 60_000;

interface ProviderContextInput {
  provider: string;
  homeDir?: string;
  signal: AbortSignal;
}

/**
 * The context for schema, validation, estimates, previews and prices. It needs
 * no key: the saved key, when there is one, goes with it for the catalogs a
 * provider serves only to key holders, and Engines says clearly when such a
 * read has none.
 */
export async function createCatalogContext(input: ProviderContextInput): Promise<ProviderCatalogContext> {
  const descriptor = findProviderCredentialDescriptor(input.provider);
  const credential = descriptor
    ? await resolveRenkuProviderCredential(descriptor.provider as ProviderCredentialId, { homeDir: input.homeDir })
    : undefined;
  return { ...(credential ? { credential } : {}), ...providerRuntime(input) };
}

/** The context for generation and recovery, which always run with the provider key. */
export async function createExecutionContext(input: ProviderContextInput & {
  outputDirectory: string;
}): Promise<ProviderExecutionContext> {
  const descriptor = findProviderCredentialDescriptor(input.provider);
  if (!descriptor || input.provider === 'world-labs') {
    throw new StructuredError({
      code: 'ENGINE_PROVIDER_UNSUPPORTED',
      message: `Provider is not available through generation execute: ${input.provider}.`,
    });
  }
  const credential = await resolveRenkuProviderCredential(
    descriptor.provider as ProviderCredentialId,
    { homeDir: input.homeDir },
  );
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
    metadataCache: createFileSystemProviderMetadataCache(
      path.join(resolveRenkuStateDir({ homeDir: input.homeDir }), 'cache', 'provider-metadata'),
    ),
    fetch: globalThis.fetch,
    signal: input.signal,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    operationTimeoutMs: OPERATION_TIMEOUT_MS,
  };
}
