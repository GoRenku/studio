import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProjectDataService } from '../project-data-service.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { readMediaGenerationReferenceProjectFile } from '../media-generation-review/local-media.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { localFilePath } from '../testing/local-file-delivery.js';

async function fixture() {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-plan-references-'));
  await writeConfig(homeDir, path.join(homeDir, 'projects'));
  const service = createProjectDataService();
  const created = await createSampleMovieProject({ projectData: service, homeDir });
  if (!created) {
    throw new Error('SQLite fixture unavailable');
  }
  const project = { homeDir, projectName: 'constantinople' };
  const screenplay = await service.readScreenplayStructure(project);
  const plan = await service.createShotPlan({ ...project, type: 'previs',
    sceneId: screenplay.screenplay.scenes[0]!.id, title: 'Council', coverage: null, shots: [] });
  const input = { ...project, shotPlanId: plan.shotPlan.id };
  const root = created.projectPath;
  const { sourceDirectory } = await service.readShotPlanPrevis(input);
  await fs.mkdir(path.join(root, sourceDirectory), { recursive: true });
  await fs.writeFile(path.join(root, sourceDirectory, 'build_previs.py'), '# fixture');
  await fs.mkdir(path.join(root, 'tmp/operations/media-generation'), { recursive: true });
  await fs.writeFile(path.join(root, 'tmp/previs.mp4'), 'video envelope');
  const revision = (await service.registerShotPlanPrevis({ ...input, sourceDirectory, renderPath: 'tmp/previs.mp4' })).revisions[0]!;
  return { service, input: { ...input, previsRevisionId: revision.id }, root, sceneId: plan.shotPlan.sceneId };
}

afterEach(() => vi.restoreAllMocks());

describe('prepared Shot Plan references', () => {
  it.each([['image', 'png', 'image/png'], ['video', 'mp4', 'video/mp4'], ['audio', 'wav', 'audio/wav']] as const)(
    'registers %s durably, previews the exact bytes, and restores through Trash', async (mediaKind, extension, mimeType) => {
      const f = await fixture();
      const sourceProjectRelativePath = `tmp/reference.${extension}`;
      await fs.writeFile(path.join(f.root, sourceProjectRelativePath), 'exact opaque reference');
      const input = { ...f.input, sourceProjectRelativePath, mediaKind, title: 'Continuation reference', summary: 'Exact source frame or interval.' };
      const report = await f.service.importShotPlanReference(input);
      const file = report.assetFile!;
      expect(report.assetFile).toMatchObject({ owner: { kind: 'project' }, type: 'shot_plan_video_reference', mediaKind,
        generationProvenance: null, origin: 'external', oneLineSummary: input.summary,
        authoredFrom: { kind: 'shotPlan', id: input.shotPlanId, previsRevisionId: input.previsRevisionId } });
      expect(file).toMatchObject({ mimeType });
      expect(file.projectRelativePath).toMatch(/^scenes\/[^/]+\/\d+-shot-plan\//);
      expect(await fs.readFile(path.join(f.root, sourceProjectRelativePath), 'utf8')).toBe('exact opaque reference');
      const served = await readMediaGenerationReferenceProjectFile({ ...f.input, projectRelativePath: file.projectRelativePath });
      expect(served.mimeType).toBe(mimeType);
      expect(await fs.readFile(localFilePath(served.delivery), 'utf8')).toBe('exact opaque reference');
      const documentPath = 'tmp/operations/media-generation/request.json';
      await fs.writeFile(path.join(f.root, documentPath), JSON.stringify({ provider: 'fixture', model: 'reference', mediaKind: 'video', prompt: null,
        request: { input: { $file: file.projectRelativePath, mimeType, reviewLabel: 'Continuation' } } }));
      const preview = await f.service.readMediaGenerationPreview({ ...f.input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG });
      expect(preview.references[0]).toMatchObject({ available: true, kind: mediaKind });
      expect(preview.diagnostics).toEqual([]);
      const second = await f.service.importShotPlanReference(input);
      expect(second.assetFile!.projectRelativePath).not.toBe(file.projectRelativePath);
      expect((await f.service.readShotPlanAssetFiles(f.input)).groups[0]?.assetFiles).toHaveLength(2);
      expect((await f.service.readShotPlanPrevis(f.input)).revisions[0]?.clips.unassignedAssetFiles).toEqual([]);
      await f.service.discardShotPlanAssetFile({ ...f.input, assetFileId: report.assetFile.id });
      expect((await f.service.readMediaGenerationPreview({ ...f.input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG })).references[0]?.available).toBe(false);
      const restored = await f.service.restoreAssetFile({ ...f.input, assetFileId: report.assetFile.id });
      expect(restored.resourceKeys).toContain(`surface:shotPlan:${f.input.shotPlanId}:assets`);
      expect((await f.service.readMediaGenerationPreview({ ...f.input, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG })).references[0]?.available).toBe(true);
    },
  );

  it('rejects invalid scope and file envelopes before creating Assets', async () => {
    const f = await fixture();
    await fs.writeFile(path.join(f.root, 'tmp/frame.png'), 'image envelope');
    const input = { ...f.input, sourceProjectRelativePath: 'tmp/frame.png', mediaKind: 'image' as const, title: 'Frame' };
    const other = await f.service.createShotPlan({ ...f.input, type: 'previs', sceneId: f.sceneId, title: 'Other', coverage: null, shots: [] });
    for (const patch of [
      { previsRevisionId: undefined }, { previsRevisionId: 'missing' }, { shotPlanId: other.shotPlan.id },
      { shotPlanId: 'missing' }, { title: '' }, { mediaKind: 'audio' as const },
      { sourceProjectRelativePath: '../outside.png' }, { sourceProjectRelativePath: 'tmp/absent.png' },
      { sourceProjectRelativePath: 'tmp/file.exe' },
    ]) {
      await expect(f.service.importShotPlanReference({ ...input, ...patch })).rejects.toHaveProperty('code');
    }
    const outside = path.join(f.input.homeDir, 'outside.png');
    await fs.writeFile(outside, 'outside');
    await fs.symlink(outside, path.join(f.root, 'tmp/escape.png'));
    await expect(f.service.importShotPlanReference({ ...input, sourceProjectRelativePath: 'tmp/escape.png' })).rejects.toHaveProperty('code');
    expect((await f.service.readShotPlanAssetFiles(f.input)).groups).toEqual([]);
  });

  it('rolls back a failed copy without deleting the prepared source', async () => {
    const f = await fixture();
    await fs.writeFile(path.join(f.root, 'tmp/frame.png'), 'frame');
    vi.spyOn(fsSync, 'copyFileSync').mockImplementation(() => { throw new Error('disk write failed'); });
    await expect(f.service.importShotPlanReference({ ...f.input, sourceProjectRelativePath: 'tmp/frame.png', mediaKind: 'image', title: 'Frame' })).rejects.toHaveProperty('code');
    expect((await f.service.readShotPlanAssetFiles(f.input)).groups).toEqual([]);
    expect(await fs.readFile(path.join(f.root, 'tmp/frame.png'), 'utf8')).toBe('frame');
  });

  it('retains revision attribution through generated image references and image edits', async () => {
    const f = await fixture();
    await fs.writeFile(path.join(f.root, 'tmp/frame.png'), 'frame');
    const input = { ...f.input, purpose: 'shot-plan.video-reference' as const, target: { kind: 'shotPlan' as const, id: f.input.shotPlanId }, sourceProjectRelativePath: 'tmp/frame.png', providerCatalog: FICTIONAL_PROVIDER_CATALOG };
    const outside = await f.service.attachGenerationMedia(input);
    expect(outside.assetFile).toMatchObject({ origin: 'external', generationProvenance: null, authoredFrom: { previsRevisionId: f.input.previsRevisionId } });
    const generationProvenance = { provider: 'fixture', model: 'image', mediaKind: 'image' as const, prompt: null, request: {} };
    const generated = await f.service.attachGenerationMedia({ ...input, generationProvenance });
    const edit = await f.service.attachGenerationMedia({ ...f.input, previsRevisionId: undefined, purpose: 'image.edit', target: { kind: 'assetFile', assetFileId: generated.assetFile.id }, sourceProjectRelativePath: 'tmp/frame.png',
      generationProvenance: { ...generationProvenance, request: { input: { $file: generated.assetFile!.projectRelativePath, reviewLabel: 'Exact source' } } }, providerCatalog: FICTIONAL_PROVIDER_CATALOG });
    expect(edit.assetFile.authoredFrom).toEqual(generated.assetFile.authoredFrom);
  });
});

describe('Shot Plan reference lists', () => {
  async function listFixture() {
    const f = await fixture();
    for (const name of ['first.png', 'last.png', 'excerpt.mp4', 'line.wav']) {
      await fs.writeFile(path.join(f.root, 'tmp', name), `bytes of ${name}`);
    }
    const reference = (source: string, mediaKind: 'image' | 'video' | 'audio', title: string) =>
      ({ source: `tmp/${source}`, mediaKind, title, previsRevision: f.input.previsRevisionId });
    return { ...f, reference };
  }

  it('H4: registers frames, excerpts and audio from one list in one write, in list order', async () => {
    const f = await listFixture();
    const report = await f.service.importShotPlanReferences({
      ...f.input,
      document: { references: [
        f.reference('first.png', 'image', 'First frame'),
        f.reference('last.png', 'image', 'Last frame'),
        { ...f.reference('excerpt.mp4', 'video', 'Approach excerpt'), summary: 'Frames 12 to 48.' },
        f.reference('line.wav', 'audio', 'Line'),
      ] },
    });

    expect(report.assetFiles.map((file) => [file.title, file.mediaKind])).toEqual([
      ['First frame', 'image'], ['Last frame', 'image'], ['Approach excerpt', 'video'], ['Line', 'audio'],
    ]);
    expect(report.assetFiles[2]).toMatchObject({ oneLineSummary: 'Frames 12 to 48.',
      authoredFrom: { kind: 'shotPlan', id: f.input.shotPlanId, previsRevisionId: f.input.previsRevisionId } });
    expect(report).toMatchObject({ valid: true, resourceKeys: [`surface:shotPlan:${f.input.shotPlanId}:assets`] });
    expect((await f.service.readShotPlanAssetFiles(f.input)).groups[0]?.assetFiles).toHaveLength(4);
    for (const file of report.assetFiles) {
      expect(await fs.readFile(path.join(f.root, file.projectRelativePath), 'utf8')).toMatch(/^bytes of /);
    }
  });

  it('reports every invalid reference at once and registers none', async () => {
    const f = await listFixture();
    const error = await f.service.importShotPlanReferences({
      ...f.input,
      document: { references: [
        f.reference('first.png', 'image', 'First frame'),
        { ...f.reference('last.png', 'image', 'Last frame'), previsRevision: undefined },
        f.reference('excerpt.mp4', 'audio', 'Wrong kind'),
        f.reference('absent.png', 'image', 'Missing'),
        { ...f.reference('line.wav', 'audio', ''), frame: 12 },
      ] },
    }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'CORE_SHOT_PLAN_REFERENCE_LIST_INVALID' });
    const issues = (error as { issues: { code: string; location: { path: string[] } }[] }).issues;
    expect(issues.map((issue) => [issue.location.path.slice(0, 2).join('.'), issue.code])).toEqual([
      ['references.4', 'CORE_SHOT_PLAN_REFERENCE_LIST_INVALID'],
      ['references.4', 'CORE_SHOT_PLAN_REFERENCE_LIST_INVALID'],
      ['references.1', 'CORE_PREVIS_GENERATION_SOURCE_INVALID'],
      ['references.2', 'CORE_SHOT_PLAN_REFERENCE_MEDIA_INVALID'],
      ['references.3', 'PROJECT_ASSET_FILE_SOURCE_NOT_FOUND'],
    ]);
    expect((await f.service.readShotPlanAssetFiles(f.input)).groups).toEqual([]);
  });

  it('writes no reference when one copy fails', async () => {
    const f = await listFixture();
    const copy = fsSync.copyFileSync;
    let copies = 0;
    vi.spyOn(fsSync, 'copyFileSync').mockImplementation((...args: Parameters<typeof fsSync.copyFileSync>) => {
      copies += 1;
      if (copies === 2) {
        throw new Error('disk write failed');
      }
      return copy(...args);
    });
    await expect(f.service.importShotPlanReferences({
      ...f.input,
      document: { references: [f.reference('first.png', 'image', 'First'), f.reference('last.png', 'image', 'Last')] },
    })).rejects.toMatchObject({ code: 'PROJECT_ASSET_FILE_DESTINATION_WRITE_FAILED' });
    expect(copies).toBe(2);
    vi.restoreAllMocks();
    expect((await f.service.readShotPlanAssetFiles(f.input)).groups).toEqual([]);
  });

  it('refuses a document that is not a reference list', async () => {
    const f = await listFixture();
    for (const document of [{}, { references: [] }, { references: ['tmp/first.png'] }, { references: [f.reference('first.png', 'image', 'First')], extra: true }]) {
      await expect(f.service.importShotPlanReferences({ ...f.input, document }), JSON.stringify(document))
        .rejects.toMatchObject({ code: 'CORE_SHOT_PLAN_REFERENCE_LIST_INVALID' });
    }
  });
});
