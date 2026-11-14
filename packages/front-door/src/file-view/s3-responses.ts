import { encodeContinuationToken, FILE_VIEW_BUCKET } from './s3-requests.js';
import type { ViewFile, ViewListing } from './saved-folder-view.js';

/** Regular file 0644 and folder 0755, as `s3fs` reads them from `x-amz-meta-mode`. */
const FILE_MODE = String(0o100644);
const FOLDER_MODE = String(0o040755);

export function listingXml(request: { prefix: string; delimiter: string; maxKeys: number }, listing: ViewListing): Response {
  const contents = listing.files.map((file) => [
    '<Contents>',
    `<Key>${escapeXml(file.key)}</Key>`,
    `<LastModified>${new Date(file.modifiedMs).toISOString()}</LastModified>`,
    `<ETag>"${escapeXml(file.etag)}"</ETag>`,
    `<Size>${file.size}</Size>`,
    '<StorageClass>STANDARD</StorageClass>',
    '</Contents>',
  ].join(''));
  const folders = listing.folders.map((folder) => `<CommonPrefixes><Prefix>${escapeXml(folder)}</Prefix></CommonPrefixes>`);
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">',
    `<Name>${FILE_VIEW_BUCKET}</Name>`,
    `<Prefix>${escapeXml(request.prefix)}</Prefix>`,
    request.delimiter ? `<Delimiter>${escapeXml(request.delimiter)}</Delimiter>` : '',
    `<MaxKeys>${request.maxKeys}</MaxKeys>`,
    `<KeyCount>${listing.files.length + listing.folders.length}</KeyCount>`,
    `<IsTruncated>${listing.truncatedAfter !== null}</IsTruncated>`,
    listing.truncatedAfter !== null ? `<NextContinuationToken>${encodeContinuationToken(listing.truncatedAfter)}</NextContinuationToken>` : '',
    ...contents,
    ...folders,
    '</ListBucketResult>',
  ].join('');
  return xmlResponse(200, body);
}

export function locationXml(): Response {
  return xmlResponse(200, '<?xml version="1.0" encoding="UTF-8"?><LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">auto</LocationConstraint>');
}

/** S3's error shape, which `s3fs` reads; never names bucket keys. */
export function s3Error(status: number, code: 'AccessDenied' | 'NoSuchKey' | 'NoSuchBucket', message: string): Response {
  return xmlResponse(status, `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${escapeXml(message)}</Message></Error>`);
}

export function fileHeaders(file: ViewFile): Headers {
  return new Headers({
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(file.size),
    'Last-Modified': new Date(file.modifiedMs).toUTCString(),
    ETag: `"${file.etag}"`,
    'Accept-Ranges': 'bytes',
    'x-amz-meta-mtime': String(Math.trunc(file.modifiedMs / 1000)),
    'x-amz-meta-mode': FILE_MODE,
  });
}

export function folderHeaders(): Headers {
  return new Headers({ 'Content-Type': 'application/x-directory', 'Content-Length': '0', 'x-amz-meta-mode': FOLDER_MODE });
}

/** A file's bytes, whole or one range, with the same headers a HEAD gives. */
export function fileBody(file: ViewFile, object: R2ObjectBody, ranged: boolean): Response {
  const headers = fileHeaders(file);
  const range = object.range as { offset?: number; length?: number } | undefined;
  if (ranged && range && typeof range.offset === 'number') {
    const length = range.length ?? object.size - range.offset;
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  return new Response(object.body, { status: 200, headers });
}

function xmlResponse(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'application/xml' } });
}

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
