import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import type { ResolvedProjectAssetFile } from '@gorenku/studio-core/server';
import { makeAssetFile } from '../testing/route-fixtures.js';
import { projectAssetFileResponse } from './asset-file-response.js';
import { STORED_OBJECT_RESPONSE_HEADER } from './stored-object-response.js';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-asset-range-'));
const absolutePath = path.join(directory, 'clip.mp4');
fs.writeFileSync(absolutePath, '0123456789');
const resolved: ResolvedProjectAssetFile = {
  delivery: { kind: 'localFile', absolutePath },
  assetFile: { ...makeAssetFile('file'), projectRelativePath: 'clip.mp4' as ResolvedProjectAssetFile['assetFile']['projectRelativePath'], mediaKind: 'video', mimeType: 'video/mp4', sizeBytes: 10 },
};
afterAll(() => fs.rmSync(directory, { recursive: true, force: true }));

it.each([
  ['bytes=2-5', '2345', 'bytes 2-5/10'],
  ['bytes=7-', '789', 'bytes 7-9/10'],
  ['bytes=-3', '789', 'bytes 7-9/10'],
  ['bytes=8-999999999999999999999', '89', 'bytes 8-9/10'],
  ['bytes=-30', '0123456789', 'bytes 0-9/10'],
])('streams the requested media bytes for %s', async (range, body, contentRange) => {
  const response = await projectAssetFileResponse(resolved, new Request('http://studio/file', { headers: { Range: range } }));
  expect(response.status).toBe(206);
  expect(response.headers.get('Accept-Ranges')).toBe('bytes');
  expect(response.headers.get('Content-Range')).toBe(contentRange);
  expect(response.headers.get('Content-Length')).toBe(String(body.length));
  expect(await response.text()).toBe(body);
});

it.each(['bytes=10-', 'bytes=-0', 'bytes=8-3', 'bytes=999999999999999999999-'])('rejects an unsatisfiable range %s', async (range) => {
  const response = await projectAssetFileResponse(resolved, new Request('http://studio/file', { headers: { Range: range } }));
  expect(response.status).toBe(416);
  expect(response.headers.get('Content-Range')).toBe('bytes */10');
  expect(await response.text()).toBe('');
});

it.each<Record<string, string>>([{}, { Range: 'bytes=0-1,4-5' }, { Range: 'unknown=0-1' }, { Range: 'bytes=2-5', 'If-Range': '"unmatched"' }])('returns the full representation when no supported unconditional single range applies', async (headers) => {
  const response = await projectAssetFileResponse(resolved, new Request('http://studio/file', { headers }));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('0123456789');
});

it('answers a stored object with no body and the stored-object header, for the front door to stream', async () => {
  const sha256 = 'c'.repeat(64);
  const response = await projectAssetFileResponse(
    { ...resolved, delivery: { kind: 'storedObject', key: 'accounts/a/projects/p/blobs/b', sha256, size: 10, contentType: 'application/octet-stream' } },
    new Request('http://studio/file', { headers: { Range: 'bytes=2-5' } }),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('');
  expect(response.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
  // The asset file record's MIME type, not the store's, is what the file is served as.
  expect(JSON.parse(response.headers.get(STORED_OBJECT_RESPONSE_HEADER)!)).toEqual({
    key: 'accounts/a/projects/p/blobs/b', sha256, size: 10, contentType: 'video/mp4',
  });
});
