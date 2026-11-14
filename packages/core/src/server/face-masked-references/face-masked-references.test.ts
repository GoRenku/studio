import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectDataService } from '../project-data-service.js';
import { closeProjectStore, openProjectStore } from '../database/lifecycle/store.js';
import { insertAssetFileRecord } from '../database/access/asset-files.js';
import { assetFiles } from '../schema/index.js';
import { createBlankMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { readMediaGenerationReferenceProjectFile } from '../media-generation-review/local-media.js';

const temporaryRoots: string[] = [];
const projectFolders: string[] = [];

afterEach(async () => {
  projectFolders.splice(0).forEach((projectFolder) => closeProjectStore({ projectFolder }));
  await Promise.all(temporaryRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('face-masked reference copies', () => {
  it('shows the fixed path and imports the painted copy once', async () => {
    const fixture = await createFixture();
    await expect(fixture.service.showFaceMaskedReference(fixture.input('asset_sheet'))).resolves.toEqual({
      sourceAssetFileId: 'asset_sheet',
      sourceProjectRelativePath: 'cast/ottavio/sheet-g003.png',
      faceMaskedProjectRelativePath: 'cast/ottavio/sheet-g003.face-masked.png',
      exists: false,
    });
    await fixture.write('tmp/media/painted.png', 'masked pixels');
    const report = await fixture.service.importFaceMaskedReference({
      ...fixture.input('asset_sheet'), sourceProjectRelativePath: 'tmp/media/painted.png',
    });
    expect(report).toMatchObject({ faceMaskedProjectRelativePath: 'cast/ottavio/sheet-g003.face-masked.png', replaced: false });
    expect(await fixture.read('cast/ottavio/sheet-g003.face-masked.png')).toBe('masked pixels');
    expect(await fixture.read('cast/ottavio/sheet-g003.png')).toBe('sheet pixels');
    await expect(fixture.service.showFaceMaskedReference(fixture.input('asset_sheet')))
      .resolves.toMatchObject({ exists: true });
  });

  it('refuses to overwrite a copy unless replace is given', async () => {
    const fixture = await createFixture();
    await fixture.write('tmp/media/first.png', 'first');
    await fixture.write('tmp/media/second.png', 'second');
    const importCopy = (file: string, replace?: boolean) => fixture.service.importFaceMaskedReference({
      ...fixture.input('asset_sheet'), sourceProjectRelativePath: file, replace,
    });
    await importCopy('tmp/media/first.png');
    await expect(importCopy('tmp/media/second.png')).rejects.toMatchObject({ code: 'CORE_FACE_MASKED_REFERENCE_EXISTS' });
    expect(await fixture.read('cast/ottavio/sheet-g003.face-masked.png')).toBe('first');
    await expect(importCopy('tmp/media/second.png', true)).resolves.toMatchObject({ replaced: true });
    expect(await fixture.read('cast/ottavio/sheet-g003.face-masked.png')).toBe('second');
  });

  it('collects every painted-file issue before writing', async () => {
    const fixture = await createFixture();
    await fixture.write('cast/ottavio/painted.jpg', 'outside tmp');
    const error = await fixture.service.importFaceMaskedReference({
      ...fixture.input('asset_sheet'), sourceProjectRelativePath: 'cast/ottavio/painted.jpg',
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'CORE_FACE_MASKED_REFERENCE_FILE_INVALID' });
    expect((error as { issues: unknown[] }).issues).toHaveLength(2);
    await expect(fs.access(path.join(fixture.projectFolder, 'cast/ottavio/sheet-g003.face-masked.png'))).rejects.toThrow();
  });

  it.each([false, true])('protects a registered masked destination when replace is %s', async (replace) => {
    const fixture = await createFixture();
    const input = { homeDir: fixture.homeDir, projectName: fixture.projectName };
    await fixture.write('research/reference.png', 'original');
    await fixture.write('research/reference.face-masked.png', 'independent asset');
    const imported = await fixture.service.importReferenceFiles({
      ...input, destination: { kind: 'research' }, files: [
        { sourceProjectRelativePath: 'research/reference.png' },
        { sourceProjectRelativePath: 'research/reference.face-masked.png' },
      ],
    });
    await fixture.write('tmp/media/painted.png', 'new mask');
    await expect(fixture.service.importFaceMaskedReference({
      ...input, assetFileId: imported.assetFiles[0]!.id,
      sourceProjectRelativePath: 'tmp/media/painted.png', replace,
    })).rejects.toMatchObject({ code: 'CORE_FACE_MASKED_REFERENCE_DESTINATION_REGISTERED' });
    expect(await fixture.read('research/reference.face-masked.png')).toBe('independent asset');
  });

  it('requires an active image source', async () => {
    const fixture = await createFixture();
    await expect(fixture.service.showFaceMaskedReference(fixture.input('asset_voice')))
      .rejects.toMatchObject({ code: 'CORE_FACE_MASKED_REFERENCE_SOURCE_INVALID' });
    await expect(fixture.service.showFaceMaskedReference(fixture.input('asset_missing')))
      .rejects.toMatchObject({ code: 'CORE_FACE_MASKED_REFERENCE_SOURCE_INVALID' });
  });

  it('resolves the copy as a reference only while its source is active', async () => {
    const fixture = await createFixture();
    const read = (projectRelativePath: string) => readMediaGenerationReferenceProjectFile({
      homeDir: fixture.homeDir, projectName: fixture.projectName, projectRelativePath,
    });
    await expect(read('cast/ottavio/sheet-g003.face-masked.png'))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_LOCAL_MEDIA_NOT_FOUND' });
    await fixture.write('cast/ottavio/sheet-g003.face-masked.png', 'masked pixels');
    await expect(read('cast/ottavio/sheet-g003.face-masked.png')).resolves.toEqual({
      delivery: { kind: 'localFile', absolutePath: path.join(fixture.projectFolder, 'cast/ottavio/sheet-g003.face-masked.png') },
      mimeType: 'image/png',
    });
    await fixture.write('cast/ottavio/unregistered.face-masked.png', 'loose file');
    await expect(read('cast/ottavio/unregistered.face-masked.png'))
      .rejects.toMatchObject({ code: 'PROJECT_ASSET_FILE_REFERENCE_NOT_TRACKED' });
    fixture.discard('asset_sheet');
    await expect(read('cast/ottavio/sheet-g003.face-masked.png'))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_LOCAL_MEDIA_NOT_FOUND' });
  });

  it('marks the copy as face masked in the request preview', async () => {
    const fixture = await createFixture();
    await fixture.write('cast/ottavio/sheet-g003.face-masked.png', 'masked pixels');
    const documentPath = 'tmp/operations/media-generation/request.json';
    await fixture.write(documentPath, JSON.stringify({
      provider: 'fictional-provider', model: 'fictional/video', mediaKind: 'video', prompt: 'Walk',
      request: {
        references: [
          { $file: 'cast/ottavio/sheet-g003.face-masked.png', reviewLabel: 'Sheet, faces masked' },
          { $file: 'cast/ottavio/sheet-g003.png', reviewLabel: 'Sheet' },
        ],
      },
    }));
    const preview = await fixture.service.readMediaGenerationPreview({
      homeDir: fixture.homeDir, projectName: fixture.projectName, documentPath,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    expect(preview.references.map(({ faceMasked, available }) => ({ faceMasked, available }))).toEqual([
      { faceMasked: true, available: true },
      { faceMasked: undefined, available: true },
    ]);
  });

  it('gives a new sheet no copy and leaves Asset listings unchanged', async () => {
    const fixture = await createFixture();
    const before = await fixture.service.listAssetFiles({ homeDir: fixture.homeDir, projectName: fixture.projectName, owner: { kind: 'project' } });
    await fixture.write('tmp/media/painted.png', 'masked pixels');
    await fixture.service.importFaceMaskedReference({ ...fixture.input('asset_sheet'), sourceProjectRelativePath: 'tmp/media/painted.png' });
    await expect(fixture.service.showFaceMaskedReference(fixture.input('asset_sheet_edit')))
      .resolves.toMatchObject({ faceMaskedProjectRelativePath: 'cast/ottavio/sheet-g7k2.face-masked.png', exists: false });
    expect(await fixture.service.listAssetFiles({ homeDir: fixture.homeDir, projectName: fixture.projectName, owner: { kind: 'project' } }))
      .toEqual(before);
  });

  it('changes only the masked preview URL when a copy is replaced', async () => {
    const fixture = await createFixture();
    const documentPath = 'tmp/operations/media-generation/request.json';
    await fixture.write(documentPath, JSON.stringify({
      provider: 'fictional-provider', model: 'fictional/video', mediaKind: 'video', prompt: 'Walk',
      request: {
        references: [
          { $file: 'cast/ottavio/sheet-g003.face-masked.png', reviewLabel: 'Sheet, faces masked' },
          { $file: 'cast/ottavio/sheet-g003.png', reviewLabel: 'Sheet' },
        ],
      },
    }));
    const input = { homeDir: fixture.homeDir, projectName: fixture.projectName };
    await fixture.write('tmp/media/painted.png', 'first mask');
    await fixture.service.importFaceMaskedReference({
      ...input, assetFileId: 'asset_sheet', sourceProjectRelativePath: 'tmp/media/painted.png',
    });
    const before = await fixture.service.readMediaGenerationPreview({ ...input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG });
    const unchanged = await fixture.service.readMediaGenerationPreview({ ...input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG });
    expect(unchanged.references[0]!.browserUrl).toBe(before.references[0]!.browserUrl);
    await fixture.write('tmp/media/painted.png', 'other mask');
    await fixture.service.importFaceMaskedReference({
      ...input, assetFileId: 'asset_sheet', sourceProjectRelativePath: 'tmp/media/painted.png', replace: true,
    });
    const after = await fixture.service.readMediaGenerationPreview({ ...input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG });
    expect(after.references[0]!.browserUrl).toContain('&v=');
    expect(after.references[0]!.browserUrl).not.toBe(before.references[0]!.browserUrl);
    expect(after.references[1]!.browserUrl).toBe(before.references[1]!.browserUrl);
    expect(after.references[1]!.browserUrl).not.toContain('&v=');
  });

  it('leaves an independently registered masked path active when its neighbor is collected', async () => {
    const fixture = await createFixture();
    const input = { homeDir: fixture.homeDir, projectName: fixture.projectName };
    await fixture.write('research/reference.png', 'original');
    await fixture.write('research/reference.face-masked.png', 'independent asset');
    const imported = await fixture.service.importReferenceFiles({
      ...input, destination: { kind: 'research' }, files: [
        { sourceProjectRelativePath: 'research/reference.png' },
        { sourceProjectRelativePath: 'research/reference.face-masked.png' },
      ],
    });
    await fixture.service.discardAssetFile({
      ...input, owner: { kind: 'project' }, assetFileId: imported.assetFiles[0]!.id,
    });
    const preview = await fixture.service.previewGarbageCollection(input);
    expect(preview.files.map((file) => file.originalProjectRelativePath)).toEqual(['research/reference.png']);
    await fixture.service.emptyTrash({ ...input, confirmationToken: preview.confirmationToken });
    expect(await fixture.read('research/reference.face-masked.png')).toBe('independent asset');
    await expect(fixture.service.resolveProjectAssetFileById({ ...input, assetFileId: imported.assetFiles[1]!.id }))
      .resolves.toMatchObject({ delivery: { kind: 'localFile', absolutePath: path.join(fixture.projectFolder, 'research/reference.face-masked.png') } });
  });

  it('moves the copy with its source when Trash is emptied', async () => {
    const fixture = await createFixture();
    const input = { homeDir: fixture.homeDir, projectName: fixture.projectName };
    const inspiration = (await fixture.service.createInspirationFolder({ ...input, name: 'Reference room' })).folder;
    const image = (await fixture.service.writeInspirationImage({
      ...input, folderId: inspiration.id, fileName: 'frame.png', contents: Buffer.from('frame'),
    })).resource.images[0]!;
    await fixture.write('tmp/media/painted.png', 'masked frame');
    const { faceMaskedProjectRelativePath } = await fixture.service.importFaceMaskedReference({
      ...input, assetFileId: image.id, sourceProjectRelativePath: 'tmp/media/painted.png',
    });
    await fixture.service.deleteInspirationImage({ ...input, folderId: inspiration.id, assetFileId: image.id });
    const preview = await fixture.service.previewGarbageCollection(input);
    expect(preview.files.map((file) => file.originalProjectRelativePath))
      .toEqual([image.projectRelativePath, faceMaskedProjectRelativePath]);
    await fixture.service.emptyTrash({ ...input, confirmationToken: preview.confirmationToken });
    await expect(fs.access(path.join(fixture.projectFolder, faceMaskedProjectRelativePath))).rejects.toThrow();
  });
});

async function createFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-face-masks-'));
  temporaryRoots.push(root);
  const homeDir = path.join(root, 'home');
  const storageRoot = path.join(root, 'movies');
  const projectName = 'face-mask-movie';
  await fs.mkdir(homeDir, { recursive: true });
  await writeConfig(homeDir, storageRoot);
  const service = createProjectDataService();
  await createBlankMovieProject({ homeDir, projectData: service, projectName, title: 'Face Mask Movie' });
  const projectFolder = path.join(storageRoot, projectName);
  projectFolders.push(projectFolder);
  const now = '2026-10-31T00:00:00.000Z';
  const record = (id: string, projectRelativePath: string, mediaKind: string) => ({
    id, ownerKey: 'project', projectRelativePath, type: 'reference', mediaKind, title: null,
    origin: 'external', availability: 'ready', createdAt: now, updatedAt: now,
  });
  const session = openProjectStore({ projectFolder, create: false });
  try {
    insertAssetFileRecord(session, record('asset_sheet', 'cast/ottavio/sheet-g003.png', 'image'));
    insertAssetFileRecord(session, record('asset_sheet_edit', 'cast/ottavio/sheet-g7k2.png', 'image'));
    insertAssetFileRecord(session, record('asset_voice', 'cast/ottavio/voice-g004.mp3', 'audio'));
  } finally {
    session.close();
  }
  const write = async (projectRelativePath: string, contents: string) => {
    const absolute = path.join(projectFolder, projectRelativePath);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, contents);
  };
  await write('cast/ottavio/sheet-g003.png', 'sheet pixels');
  await write('cast/ottavio/sheet-g7k2.png', 'edited sheet pixels');
  await write('cast/ottavio/voice-g004.mp3', 'voice');
  return {
    service, homeDir, projectName, projectFolder, write,
    read: (projectRelativePath: string) => fs.readFile(path.join(projectFolder, projectRelativePath), 'utf8'),
    input: (assetFileId: string) => ({ homeDir, projectName, assetFileId }),
    discard: (assetFileId: string) => {
      const discardSession = openProjectStore({ projectFolder, create: false });
      try {
        discardSession.db.update(assetFiles).set({ discardedAt: now }).where(eq(assetFiles.id, assetFileId)).run();
      } finally {
        discardSession.close();
      }
    },
  };
}
