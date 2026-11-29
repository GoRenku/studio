import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProjectDataService } from '../../project-data-service.js';
import { createBlankMovieProject, writeConfig } from '../../testing/project-data-fixtures.js';
import { localFilePath } from '../../testing/local-file-delivery.js';

describe('Project supporting files', () => {
  const service = createProjectDataService();
  let homeDir: string;
  const projectName = 'file-library';

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-file-library-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    await createBlankMovieProject({ homeDir, projectData: service, projectName, title: 'File Library' });
  });

  async function importNotes(filename: string, contents = filename) {
    const sourcePath = path.join(homeDir, filename);
    await fs.writeFile(sourcePath, contents);
    return service.importScreenplaySupportingMaterial({ projectName, homeDir, sourcePath });
  }

  it('uploads opaque bytes through the existing importer and rejects path filenames', async () => {
    const contents = new TextEncoder().encode('Opaque source notes').buffer;
    const input = { projectName, homeDir, fileName: 'research.md', contents };
    const report = await service.uploadScreenplaySupportingMaterial(input);
    expect(report.status).toBe('imported');
    expect(report.material.title).toBe('research.md');
    const information = await service.resolveProjectSupportingFile({ projectName, homeDir, assetFileId: report.material.id });
    expect(await fs.readFile(localFilePath(information.delivery), 'utf8')).toBe('Opaque source notes');
    expect((await service.uploadScreenplaySupportingMaterial(input)).status).toBe('unchanged');
    for (const fileName of ['../notes.txt', 'C:\\notes.txt', '', '..']) {
      await expect(service.uploadScreenplaySupportingMaterial({ ...input, fileName }))
        .rejects.toMatchObject({ code: 'SCREENPLAY_SUPPORTING_MATERIAL_INVALID_SOURCE' });
    }
  });

  it('preserves a successful upload and reports a warning when temporary cleanup fails', async () => {
    const stagedUpload = path.join('tmp', 'imports', 'cleanup-warning');
    const removeFile = fsSync.rmSync.bind(fsSync);
    const rm = vi.spyOn(fsSync, 'rmSync').mockImplementation((target, options) => {
      if (String(target).includes(stagedUpload)) {
        throw new Error('temporary file is locked');
      }
      return removeFile(target, options);
    });
    try {
      const report = await service.uploadScreenplaySupportingMaterial({
        projectName,
        homeDir,
        fileName: 'cleanup-warning.md',
        contents: new TextEncoder().encode('Imported before cleanup').buffer,
      });
      expect(report.status).toBe('imported');
      expect(report.warnings).toMatchObject([{
        code: 'SCREENPLAY_SUPPORTING_MATERIAL_UPLOAD_CLEANUP_FAILED',
        severity: 'warning',
        location: { filePath: expect.stringMatching(/^tmp\/imports\/cleanup-warning-[0-9a-f]{12}\.md$/) },
      }]);
      const information = await service.resolveProjectSupportingFile({ projectName, homeDir, assetFileId: report.material.id });
      expect(await fs.readFile(localFilePath(information.delivery), 'utf8')).toBe('Imported before cleanup');
      expect(rm).toHaveBeenCalledWith(expect.stringContaining(stagedUpload), expect.anything());
    } finally {
      rm.mockRestore();
    }
  });

  async function importFdx(extra = '') {
    const sourcePath = path.join(homeDir, 'screenplay.fdx');
    await fs.writeFile(sourcePath, '<FinalDraft DocumentType="Script"><Content>'
      + '<Paragraph Type="Scene Heading"><Text>INT. WORKSHOP - DAY</Text></Paragraph>'
      + `</Content>${extra}</FinalDraft>`);
    return service.importFdxScreenplay({ projectName, homeDir, sourcePath });
  }

  it('pages a mixed collection and protects current and historical FDX sources', async () => {
    const original = await importFdx();
    const revisions = await service.listScreenplayRevisions({ projectName, homeDir });
    const notes = await importNotes('research.md');
    const refreshed = await importFdx('<TitlePage/>');
    expect(refreshed.resourceKeys).toEqual(['screenplay:fdx-export', 'surface:project:assets']);
    expect(await service.listScreenplayRevisions({ projectName, homeDir })).toEqual(revisions);
    expect(notes.resourceKeys).toEqual(['surface:project:assets']);
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await service.listProjectSupportingFiles({ projectName, homeDir, limit: 1, cursor });
      expect(page.items).toHaveLength(1);
      ids.push(page.items[0]!.assetFile.id);
      cursor = page.nextCursor;
    } while (cursor);
    expect(new Set(ids).size).toBe(3);
    for (const assetFileId of [original.screenplayImport.sourceAssetFileId, refreshed.screenplayImport.sourceAssetFileId]) {
      expect((await service.readProjectSupportingFileInformation({ projectName, homeDir, assetFileId })).supportingFile.deleteBlock?.code)
        .toBe('SCREENPLAY_FDX_SOURCE_PROTECTED');
      await expect(service.discardProjectSupportingFile({ projectName, homeDir, assetFileId }))
        .rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_PROTECTED' });
      await expect(service.discardAssetFile({ projectName, homeDir, assetFileId, owner: { kind: 'project' } }))
        .rejects.toMatchObject({ code: 'SCREENPLAY_FDX_SOURCE_PROTECTED' });
    }
  });

  it('discards and restores supporting material without altering the external file', async () => {
    const imported = await importNotes('notes.txt', 'Exact retained bytes');
    const assetFileId = imported.material.id;
    const input = { projectName, homeDir, assetFileId };
    const information = await service.resolveProjectSupportingFile(input);
    expect(await fs.readFile(localFilePath(information.delivery), 'utf8')).toBe('Exact retained bytes');
    expect(information.supportingFile.deleteBlock).toBeNull();
    const discarded = await service.discardProjectSupportingFile(input);
    expect(discarded.resourceKeys).toContain('surface:project:assets');
    expect((await service.listProjectSupportingFiles({ projectName, homeDir })).items).toEqual([]);
    await expect(service.resolveProjectSupportingFile(input)).rejects.toMatchObject({ code: 'SCREENPLAY_SUPPORTING_FILE_INVALID_ASSET' });
    const restored = await service.restoreAssetFile(input);
    expect(restored.resourceKeys).toContain('surface:project:assets');
    expect((await service.listProjectSupportingFiles({ projectName, homeDir })).items).toHaveLength(1);
    expect(await fs.readFile(path.join(homeDir, 'notes.txt'), 'utf8')).toBe('Exact retained bytes');
  });

  it('keeps metadata readable for missing bytes and rejects files escaping the Project', async () => {
    const imported = await importNotes('notes.txt');
    const input = { projectName, homeDir, assetFileId: imported.material.id };
    const information = await service.readProjectSupportingFileInformation(input);
    const retainedPath = localFilePath((await service.resolveProjectSupportingFile(input)).delivery);
    await fs.rename(retainedPath, `${retainedPath}.removed`);
    expect(await service.readProjectSupportingFileInformation(input)).toEqual(information);
    await expect(service.resolveProjectSupportingFile(input)).rejects.toMatchObject({ code: 'CORE_PROJECT_ASSET_FILE_NOT_FOUND' });
    await fs.symlink(path.join(homeDir, 'notes.txt'), retainedPath);
    await expect(service.resolveProjectSupportingFile(input)).rejects.toMatchObject({ code: 'CORE_PROJECT_FILE_PATH_INVALID' });
  });

  it('does not resolve an Asset through a different Project', async () => {
    const imported = await importNotes('notes.txt');
    await createBlankMovieProject({ homeDir, projectData: service, projectName: 'other', title: 'Other' });
    await expect(service.readProjectSupportingFileInformation({ projectName: 'other', homeDir, assetFileId: imported.material.id }))
      .rejects.toMatchObject({ code: 'SCREENPLAY_SUPPORTING_FILE_INVALID_ASSET' });
  });
});
