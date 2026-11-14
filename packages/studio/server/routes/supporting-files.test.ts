import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { createStructuredError } from '@gorenku/studio-diagnostics';
import { createSupportingFilesRoute } from './supporting-files.js';
import { createStudioApiTokenMiddleware } from '../http/studio-api-token.js';
import { fakeProjectDataService } from '../testing/fake-project-data-service.js';
import { makeAssetFile } from '../testing/route-fixtures.js';
import { STORED_OBJECT_RESPONSE_HEADER } from '../http/stored-object-response.js';

describe('supporting file routes', () => {
  it('requires a token for upload and delegates exact bytes to Core', async () => {
    const { projectData, app } = fixture();
    projectData.uploadScreenplaySupportingMaterial = vi.fn().mockResolvedValue({ status: 'imported' });
    const url = '/projects/movie/supporting-files?fileName=Research%20notes.md';
    expect((await app.request(url, { method: 'POST', body: 'notes' })).status).toBe(403);
    const response = await app.request(url, { method: 'POST', body: 'notes', headers: { 'X-Renku-Studio-Token': 'test-token' } });
    expect(response.status).toBe(201);
    const input = vi.mocked(projectData.uploadScreenplaySupportingMaterial).mock.calls[0]![0];
    expect(input.fileName).toBe('Research notes.md');
    expect(new TextDecoder().decode(input.contents)).toBe('notes');
  });
  it('returns 200 when Core deduplicates an existing supporting file', async () => {
    const { projectData, app } = fixture();
    projectData.uploadScreenplaySupportingMaterial = vi.fn().mockResolvedValue({ status: 'unchanged' });
    const response = await app.request('/projects/movie/supporting-files?fileName=notes.md', {
      method: 'POST', body: 'notes', headers: { 'X-Renku-Studio-Token': 'test-token' },
    });
    expect(response.status).toBe(200);
  });
  function fixture() {
    const projectData = fakeProjectDataService();
    const app = new Hono().route('/projects/:projectName', createSupportingFilesRoute({
      projectData, edition: 'local', requireToken: createStudioApiTokenMiddleware({ value: 'test-token' }),
    }));
    return { projectData, app };
  }
  it('delegates paging and protects mutations', async () => {
    const { projectData, app } = fixture();
    projectData.listProjectSupportingFiles = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    expect((await app.request('/projects/movie/supporting-files?limit=12&cursor=next')).status).toBe(200);
    expect(projectData.listProjectSupportingFiles).toHaveBeenCalledWith({ projectName: 'movie', limit: 12, cursor: 'next' });
    for (const [action, method] of [['', 'DELETE'], ['/open-folder', 'POST']]) {
      expect((await app.request(`/projects/movie/supporting-files/id${action}`, { method })).status).toBe(403);
      expect((await app.request(`/projects/movie/supporting-files/id${action}`, {
        method, headers: { 'X-Renku-Studio-Token': 'test-token', Origin: 'https://foreign.example' },
      })).status).toBe(403);
    }
  });
  it('maps domain errors without exposing a successful response', async () => {
    const { projectData, app } = fixture();
    projectData.discardProjectSupportingFile = vi.fn().mockRejectedValue(createStructuredError({
      code: 'SCREENPLAY_FDX_SOURCE_PROTECTED', message: 'Protected source',
    }));
    const response = await app.request('/projects/movie/supporting-files/id', {
      method: 'DELETE', headers: { 'X-Renku-Studio-Token': 'test-token' },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'SCREENPLAY_FDX_SOURCE_PROTECTED' } });
  });
  it('serves XML as inert text and downloads exact bytes', async () => {
    const { projectData, app } = fixture();
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'supporting-response-'));
    const absolutePath = path.join(folder, 'script.fdx');
    const bytes = '<?xml-stylesheet href="https://example.com/style.xsl"?><FinalDraft/>';
    await fs.writeFile(absolutePath, bytes);
    projectData.resolveProjectSupportingFile = vi.fn().mockResolvedValue({
      supportingFile: { assetFile: { ...makeAssetFile('source'), projectRelativePath: 'supporting-files/script.fdx' }, sourceAssetFileId: 'file', deleteBlock: null },
      delivery: { kind: 'localFile', absolutePath },
    });
    const preview = await app.request('/projects/movie/supporting-files/source/content');
    expect(preview.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(preview.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(preview.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await preview.text()).toBe(bytes);
    const download = await app.request('/projects/movie/supporting-files/source/download');
    expect(download.headers.get('Content-Disposition')).toContain('attachment');
    expect(await download.text()).toBe(bytes);
  });
  it('names a stored object for the front door, with the headers of a file on this computer', async () => {
    const { projectData, app } = fixture();
    const sha256 = 'd'.repeat(64);
    projectData.resolveProjectSupportingFile = vi.fn().mockResolvedValue({
      supportingFile: { assetFile: { ...makeAssetFile('source'), projectRelativePath: 'supporting-files/script.fdx' }, sourceAssetFileId: 'file', deleteBlock: null },
      delivery: { kind: 'storedObject', key: 'blobs/script', sha256, size: 12, contentType: 'application/xml' },
    });
    const preview = await app.request('/projects/movie/supporting-files/source/content');
    expect(await preview.text()).toBe('');
    expect(preview.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(preview.headers.get('Content-Disposition')).toContain('inline');
    expect(JSON.parse(preview.headers.get(STORED_OBJECT_RESPONSE_HEADER)!)).toEqual({ key: 'blobs/script', sha256, size: 12, contentType: 'text/plain; charset=utf-8' });
    const download = await app.request('/projects/movie/supporting-files/source/download');
    expect(JSON.parse(download.headers.get(STORED_OBJECT_RESPONSE_HEADER)!)).toMatchObject({ contentType: 'application/octet-stream' });
    expect((await app.request('/projects/movie/supporting-files/source/open-folder', { method: 'POST', headers: { 'X-Renku-Studio-Token': 'test-token' } })).status).toBe(400);
  });
  it('downloads formats the browser cannot display', async () => {
    const { projectData, app } = fixture();
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'supporting-binary-'));
    const absolutePath = path.join(folder, 'notes.docx');
    const bytes = Buffer.from([0xc3, 0x28]);
    await fs.writeFile(absolutePath, bytes);
    projectData.resolveProjectSupportingFile = vi.fn().mockResolvedValue({
      supportingFile: { assetFile: { ...makeAssetFile('source'), projectRelativePath: 'supporting-files/notes.docx' }, sourceAssetFileId: 'file', deleteBlock: null },
      delivery: { kind: 'localFile', absolutePath },
    });
    const response = await app.request('/projects/movie/supporting-files/source/content');
    expect(response.headers.get('Content-Disposition')).toContain('attachment');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });
});
