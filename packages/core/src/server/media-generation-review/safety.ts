import path from 'node:path';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { JsonValue } from '../../client/json.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';
import { ProjectDataError } from '../project-data-error.js';

const SECRET_FIELD = /^(?:authorization|cookie|set-cookie|api[-_]?key|token|access[-_]?token|secret|credential|password)$/i;
const SIGNED_QUERY_FIELD = /^(?:x-amz-signature|x-amz-credential|signature|sig|token|access_token|key-pair-id|policy)$/i;
/** Cloud storage hosts whose links are short-lived whichever provider wrote them; providers add their own hosts. */
const CLOUD_STORAGE_HOSTS = ['storage.googleapis.com', 'amazonaws.com'] as const;

/** One value that may not be stored, at its path inside the checked value. */
interface UnsafeValue {
  path: Array<string | number>;
  message: string;
}

/**
 * A saved request may hold no secret, local path, credential-bearing link or
 * short-lived file link: neither a cloud storage link nor a link on a host
 * that a provider in the catalog declares temporary.
 */
export function assertSafeMediaGenerationRequest(
  value: JsonValue,
  kind: 'review' | 'provenance',
  providerCatalog: ProviderCatalog,
): void {
  const temporaryHosts = [...CLOUD_STORAGE_HOSTS, ...providerCatalog.flatMap((descriptor) => descriptor.temporaryMediaHosts)];
  throwUnsafeValues(kind, 'request', unsafeValues(value, [], temporaryHosts));
}

/** A receipt may keep unsigned provider output links; every value it may not keep is named at once. */
export function assertSafeMediaGenerationReceipt(value: JsonValue): void {
  throwUnsafeValues('provenance', 'receipt', unsafeValues(value, [], []));
}

function unsafeValues(
  value: JsonValue,
  pathSegments: Array<string | number>,
  temporaryHosts: readonly string[],
): UnsafeValue[] {
  if (typeof value === 'string') {
    return unsafeString(value, pathSegments, temporaryHosts);
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => unsafeValues(entry, [...pathSegments, index], temporaryHosts));
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) => {
      const entryPath = [...pathSegments, key];
      return SECRET_FIELD.test(key)
        ? [{ path: entryPath, message: `Secret-bearing field is not allowed at ${formatPath(entryPath)}.` }]
        : unsafeValues(entry, entryPath, temporaryHosts);
    });
  }
  return [];
}

function unsafeString(
  value: string,
  pathSegments: Array<string | number>,
  temporaryHosts: readonly string[],
): UnsafeValue[] {
  if (path.isAbsolute(value) || path.win32.isAbsolute(value)) {
    return [{ path: pathSegments, message: `Absolute local path is not allowed at ${formatPath(pathSegments)}.` }];
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return [];
  }
  if (url.username || url.password
    || [...url.searchParams.keys()].some((key) => SIGNED_QUERY_FIELD.test(key))) {
    return [{ path: pathSegments, message: `Credential-bearing URL is not allowed at ${formatPath(pathSegments)}.` }];
  }
  if (temporaryHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    return [{ path: pathSegments, message: `Provider transport URL is not allowed at ${formatPath(pathSegments)}.` }];
  }
  return [];
}

function throwUnsafeValues(kind: 'review' | 'provenance', field: 'request' | 'receipt', values: UnsafeValue[]): void {
  if (values.length === 0) {
    return;
  }
  const code = kind === 'review'
    ? 'CORE_MEDIA_GENERATION_REVIEW_UNSAFE'
    : 'CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE';
  const suggestion = field === 'receipt'
    ? 'Remove these values from the receipt: keep the provider ids and leave out secrets and signed links.'
    : 'Remove secrets, signed links, provider transport links and absolute paths from the request.';
  throw new ProjectDataError(
    code,
    values.length === 1
      ? values[0]!.message
      : `${values.length} values are not allowed in the ${field}: ${values.map((value) => formatPath(value.path)).join(', ')}.`,
    {
      issues: values.map((value) => createDiagnosticError(
        code,
        value.message,
        { path: [field, ...value.path.map(String)] },
        suggestion,
      )),
      suggestion,
    },
  );
}

function formatPath(pathSegments: Array<string | number>): string {
  return pathSegments.length === 0 ? '(root)' : pathSegments.join('.');
}
