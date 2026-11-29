import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MediaPurpose } from '../../client/media-attachments.js';
import { createProjectDataService } from '../project-data-service.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';

/** A Previs plan with one registered revision and outside media in tmp/uploads/. */
async function fixture() {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-outside-media-'));
  await writeConfig(homeDir, path.join(homeDir, 'projects'));
  const service = createProjectDataService();
  const created = await createSampleMovieProject({ projectData: service, homeDir });
  if (!created) {
    throw new Error('SQLite fixture unavailable');
  }
  const project = { homeDir, projectName: 'constantinople' };
  const scene = (await service.readScreenplayStructure(project)).screenplay.scenes[0]!;
  const plan = await service.createShotPlan({ ...project, type: 'previs', sceneId: scene.id, title: 'Gate', coverage: null, shots: [] });
  const shotPlanId = plan.shotPlan.id;
  const { sourceDirectory } = await service.readShotPlanPrevis({ ...project, shotPlanId });
  await fs.mkdir(path.join(created.projectPath, sourceDirectory), { recursive: true });
  await fs.writeFile(path.join(created.projectPath, sourceDirectory, 'scene.blend'), 'source envelope');
  await fs.mkdir(path.join(created.projectPath, 'tmp', 'uploads'), { recursive: true });
  for (const name of ['previs.mp4', 'from-website.mp4', 'frame.png', 'retouched.png', 'recut.mp4']) {
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'uploads', name), `outside ${name}`);
  }
  const revision = (await service.registerShotPlanPrevis({ ...project, shotPlanId, sourceDirectory, renderPath: 'tmp/uploads/previs.mp4' })).revisions[0]!;
  return { service, project, shotPlanId, previsRevisionId: revision.id };
}

const SHOT_PLAN_PURPOSES: ReadonlyArray<readonly [MediaPurpose, string, 'video' | 'image']> = [
  ['shot-plan.video-generation', 'tmp/uploads/from-website.mp4', 'video'],
  ['shot-plan.video-first-frame', 'tmp/uploads/frame.png', 'image'],
  ['shot-plan.video-last-frame', 'tmp/uploads/frame.png', 'image'],
  ['shot-plan.video-storyboard', 'tmp/uploads/frame.png', 'image'],
  ['shot-plan.video-reference', 'tmp/uploads/frame.png', 'image'],
  ['image.create', 'tmp/uploads/frame.png', 'image'],
];

describe('media made outside Renku', () => {
  it.each(SHOT_PLAN_PURPOSES)('attaches %s without a generation record', async (purpose, source, mediaKind) => {
    const f = await fixture();
    const report = await f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose, target: { kind: 'shotPlan', id: f.shotPlanId }, previsRevisionId: f.previsRevisionId, sourceProjectRelativePath: source,
    });
    expect(report.generationProvenance).toBeNull();
    expect(report.assetFile).toMatchObject({ origin: 'external', generationProvenance: null, mediaKind, authoredFrom: { id: f.shotPlanId, previsRevisionId: f.previsRevisionId } });
    await expect(f.service.readAssetFileMediaGenerationRequest({ ...f.project, assetFileId: report.assetFile.id }))
      .rejects.toMatchObject({ code: 'CORE_MEDIA_GENERATION_PROVENANCE_MISSING' });
  });

  it('becomes a clip take, and a generated take keeps its record', async () => {
    const f = await fixture();
    const clip = (await f.service.createShotPlanClip({ ...f.project, shotPlanId: f.shotPlanId, previsRevisionId: f.previsRevisionId })).clips[0]!;
    const outside = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'shot-plan.video-generation', clipId: clip.id, sourceProjectRelativePath: 'tmp/uploads/from-website.mp4' });
    const record = { provider: 'fixture', model: 'video', mediaKind: 'video' as const, prompt: 'Opaque', request: {} };
    const generated = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'shot-plan.video-generation', clipId: clip.id, sourceProjectRelativePath: 'tmp/uploads/recut.mp4', generationProvenance: record });
    const takes = (await f.service.readShotPlanClips({ ...f.project, shotPlanId: f.shotPlanId, previsRevisionId: f.previsRevisionId })).clips[0]!.takes;
    expect(takes.map((take) => take.assetFileId)).toEqual([outside.assetFile.id, generated.assetFile.id]);
    expect(outside.assetFile).toMatchObject({ origin: 'external', generationProvenance: null });
    expect(generated.assetFile).toMatchObject({ origin: 'generated', generationProvenance: record });
  });

  it('adds a hand-edited image and a recut video as new versions beside their sources', async () => {
    const f = await fixture();
    const target = { kind: 'shotPlan' as const, id: f.shotPlanId };
    const image = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'shot-plan.video-reference', target, previsRevisionId: f.previsRevisionId, sourceProjectRelativePath: 'tmp/uploads/frame.png' });
    const video = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'shot-plan.video-generation', target, previsRevisionId: f.previsRevisionId, sourceProjectRelativePath: 'tmp/uploads/from-website.mp4' });

    const imageEdit = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'image.edit', target: { kind: 'assetFile', assetFileId: image.assetFile.id }, sourceProjectRelativePath: 'tmp/uploads/retouched.png' });
    expect(imageEdit.assetFile).toMatchObject({ origin: 'external', generationProvenance: null, type: image.assetFile.type, authoredFrom: image.assetFile.authoredFrom });
    const videoEdit = await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'video.edit', target: { kind: 'assetFile', assetFileId: video.assetFile.id }, sourceProjectRelativePath: 'tmp/uploads/recut.mp4' });
    expect(videoEdit.assetFile).toMatchObject({ origin: 'external', generationProvenance: null, type: video.assetFile.type });
    expect(path.dirname(videoEdit.assetFile.projectRelativePath)).toBe(path.dirname(video.assetFile.projectRelativePath));

    const unrelated = { provider: 'fixture', model: 'edit', mediaKind: 'image' as const, prompt: null, request: { input: { $file: 'tmp/uploads/frame.png', reviewLabel: 'Not the source' } } };
    await expect(f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'image.edit', target: { kind: 'assetFile', assetFileId: image.assetFile.id }, sourceProjectRelativePath: 'tmp/uploads/retouched.png', generationProvenance: unrelated }))
      .rejects.toMatchObject({ code: 'CORE_IMAGE_EDIT_SOURCE_REFERENCE_MISSING' });
  });

  it('still needs the right target for edits and dialogue audio', async () => {
    const f = await fixture();
    await expect(f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'image.edit', target: { kind: 'shotPlan', id: f.shotPlanId }, sourceProjectRelativePath: 'tmp/uploads/retouched.png' }))
      .rejects.toMatchObject({ code: 'CORE_GENERATION_ATTACHMENT_TARGET_INVALID' });
    await expect(f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'shot-plan.dialogue-audio', target: { kind: 'shotPlan', id: f.shotPlanId }, sourceProjectRelativePath: 'tmp/uploads/recut.mp4' }))
      .rejects.toMatchObject({ code: 'CORE_GENERATION_ATTACHMENT_TARGET_INVALID' });
  });
});
