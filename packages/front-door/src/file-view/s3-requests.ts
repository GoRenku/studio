/** The one bucket name the sandbox mounts; its keys are `<project folder>/<project-relative path>`. */
export const FILE_VIEW_BUCKET = 'project-files';

const DEFAULT_MAX_KEYS = 1000;

/** The read-only requests a read-only `s3fs` mount sends, path style. */
export type FileViewRequest =
  | { kind: 'bucket-head' }
  | { kind: 'bucket-location' }
  | { kind: 'list'; prefix: string; delimiter: string; after: string; maxKeys: number }
  | { kind: 'object-head'; key: string }
  | { kind: 'object-get'; key: string };

/** Reads a request into one of the supported kinds; null for anything else, which is refused. */
export function readFileViewRequest(request: Request): FileViewRequest | null {
  const url = new URL(request.url);
  const segments = url.pathname.split('/').slice(1);
  if (segments[0] !== FILE_VIEW_BUCKET || (request.method !== 'GET' && request.method !== 'HEAD')) {
    return null;
  }
  const key = segments.slice(1).map(decodeURIComponent).join('/');
  if (key.length > 0) {
    return { kind: request.method === 'HEAD' ? 'object-head' : 'object-get', key };
  }
  if (request.method === 'HEAD') {
    return { kind: 'bucket-head' };
  }
  return readBucketGet(url.searchParams);
}

function readBucketGet(params: URLSearchParams): FileViewRequest | null {
  if (params.has('location')) {
    return { kind: 'bucket-location' };
  }
  if (params.get('list-type') !== '2') {
    return null;
  }
  const token = params.get('continuation-token');
  const maxKeys = Number(params.get('max-keys') ?? DEFAULT_MAX_KEYS);
  return {
    kind: 'list',
    prefix: params.get('prefix') ?? '',
    delimiter: params.get('delimiter') ?? '',
    after: token ? decodeContinuationToken(token) : (params.get('start-after') ?? ''),
    maxKeys: Number.isInteger(maxKeys) && maxKeys > 0 ? Math.min(maxKeys, DEFAULT_MAX_KEYS) : DEFAULT_MAX_KEYS,
  };
}

export function encodeContinuationToken(after: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(after)));
}

function decodeContinuationToken(token: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(token), (character) => character.charCodeAt(0)));
}
