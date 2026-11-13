import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProjectDataService } from '../project-data-service.js';
import { openProjectSession } from '../database/lifecycle/active-session.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';
import { setAssetFileGenerationProvenance } from './generation-provenance.js';

describe('Asset generation provenance', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-asset-provenance-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
  });

  it('A4: asset list and cast context leave out generation provenance unless asked for it', async () => {
    const projectData = createProjectDataService();
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'image.png'), 'image');
    const owner = { kind: 'castMember' as const, id: 'cast_test0002' };
    const generationProvenance = { provider: 'fixture', model: 'image', mediaKind: 'image' as const, prompt: 'A long opaque prompt', request: { prompt: 'A long opaque prompt' } };
    const attached = await projectData.attachGenerationMedia({
      projectName: 'constantinople', homeDir, purpose: 'cast.profile', target: owner,
      sourceProjectRelativePath: 'tmp/image.png', generationProvenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    const project = { projectName: 'constantinople', homeDir };

    const listed = await projectData.listAssetFilePage({ ...project, owner });
    expect(listed.items.map((assetFile) => assetFile.id)).toEqual([attached.assetFile.id]);
    expect(listed.items[0]).not.toHaveProperty('generationProvenance');
    const withProvenance = await projectData.listAssetFilePage({ ...project, owner, includeGenerationProvenance: true });
    expect(withProvenance.items[0]).toEqual({ ...listed.items[0], generationProvenance });

    const context = await projectData.readCastContext({ ...project, castMemberId: owner.id });
    expect(context.assetFiles.find((assetFile) => assetFile.id === attached.assetFile.id)).not.toHaveProperty('generationProvenance');
    const contextWithProvenance = await projectData.readCastContext({ ...project, castMemberId: owner.id, includeGenerationProvenance: true });
    expect(contextWithProvenance.assetFiles.find((assetFile) => assetFile.id === attached.assetFile.id)?.generationProvenance).toEqual(generationProvenance);
  });

  it('persists an unsigned provider output URL in the attachment receipt', async () => {
    const projectData = createProjectDataService();
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'image.png'), 'image');
    const generationProvenance = {
      provider: 'acme',
      model: 'acme/image-basic',
      mediaKind: 'image' as const,
      prompt: 'A generated image',
      request: { prompt: 'A generated image' },
      receipt: {
        requestId: 'acme_job_1',
        output: {
          image: {
            url: 'https://v3b.files.acme.test/files/output.png',
            content_type: 'image/png',
          },
        },
      },
    };

    const attached = await projectData.attachGenerationMedia({
      projectName: 'constantinople',
      homeDir,
      purpose: 'project.cover',
      target: { kind: 'project', id: 'project' },
      sourceProjectRelativePath: 'tmp/image.png',
      generationProvenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });

    expect(attached.generationProvenance).toEqual(generationProvenance);
    const assetFiles = await projectData.listAssetFiles({
      projectName: 'constantinople',
      homeDir,
      owner: { kind: 'project' },
    });
    expect(assetFiles.find((assetFile) => assetFile.id === attached.assetFile.id)?.generationProvenance)
      .toEqual(generationProvenance);
  });

  it('retains an opaque video completion receipt after import and reopening the Project', async () => {
    const projectData = createProjectDataService();
    const created = await createSampleMovieProject({ projectData, homeDir });
    expect(created).not.toBeNull();
    const screenplay = await projectData.readScreenplayStructure({
      projectName: 'constantinople', homeDir,
    });
    const plan = await projectData.createShotPlan({
      projectName: 'constantinople', homeDir,
      sceneId: screenplay.screenplay.scenes[0]!.id,
      type: 'shot-list', title: 'Draft persistence', coverage: null, shots: [],
    });
    const projectFolder = created!.projectPath;
    await fs.mkdir(path.join(projectFolder, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(projectFolder, 'tmp', 'preview.mp4'), 'preview video');
    const generationProvenance = {
      provider: 'atlas', model: 'atlas/video-preview', mediaKind: 'video' as const,
      prompt: 'A courier sets down a parcel',
      request: { prompt: 'A courier sets down a parcel', preview: true },
      receipt: { requestId: 'atlas_job_1', completionReference: 'opaque_completion_1' },
    };
    const attached = await projectData.attachGenerationMedia({
      projectName: 'constantinople', homeDir,
      purpose: 'shot-plan.video-generation',
      target: { kind: 'shotPlan', id: plan.shotPlan.id },
      sourceProjectRelativePath: 'tmp/preview.mp4', generationProvenance,
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    expect(attached.generationProvenance).toEqual(generationProvenance);

    const reopened = await openProjectSession({ projectName: 'constantinople', homeDir });
    reopened.session.close();
    const retained = await createProjectDataService().listAssetFilePage({
      projectName: 'constantinople', homeDir, owner: { kind: 'project' }, includeGenerationProvenance: true,
    });
    const saved = retained.items.find((assetFile) => assetFile.id === attached.assetFile.id);
    expect(saved?.generationProvenance).toEqual(generationProvenance);
    expect(await fs.readFile(path.join(projectFolder, saved!.projectRelativePath), 'utf8'))
      .toBe('preview video');
    await fs.writeFile(path.join(projectFolder, 'tmp', 'completed.mp4'), 'completed video');
    const completed = await createProjectDataService().attachGenerationMedia({
      projectName: 'constantinople', homeDir,
      purpose: 'shot-plan.video-generation',
      target: { kind: 'shotPlan', id: plan.shotPlan.id },
      sourceProjectRelativePath: 'tmp/completed.mp4',
      generationProvenance: {
        provider: 'atlas', model: 'atlas/video-complete', mediaKind: 'video', prompt: null,
        request: { completionReference: 'opaque_completion_1' },
        receipt: { requestId: 'atlas_job_2' },
      },
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    expect(completed.assetFile.id).not.toBe(attached.assetFile.id);
    const afterCompletion = await createProjectDataService().listAssetFilePage({
      projectName: 'constantinople', homeDir, owner: { kind: 'project' }, includeGenerationProvenance: true,
    });
    expect(afterCompletion.items.find((assetFile) => assetFile.id === attached.assetFile.id)?.generationProvenance)
      .toEqual(generationProvenance);
    expect(await fs.readFile(path.join(projectFolder, saved!.projectRelativePath), 'utf8'))
      .toBe('preview video');
  });

  it('rejects a different second provenance value without replacing the first', async () => {
    const projectData = createProjectDataService();
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'image.png'), 'image');
    const attached = await projectData.attachGenerationMedia({
      projectName: 'constantinople',
      homeDir,
      purpose: 'project.cover',
      target: { kind: 'project', id: 'project' },
      sourceProjectRelativePath: 'tmp/image.png',
      providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    });
    const first = {
      provider: 'acme',
      model: 'acme/image-basic',
      mediaKind: 'image' as const,
      prompt: 'First prompt',
      request: { prompt: 'First prompt' },
    };
    const second = { ...first, prompt: 'Second prompt', request: { prompt: 'Second prompt' } };
    const opened = await openProjectSession({ projectName: 'constantinople', homeDir });
    try {
      setAssetFileGenerationProvenance(opened.session, {
        assetFileId: attached.assetFile.id,
        generationProvenance: first,
      });
      expect(() => setAssetFileGenerationProvenance(opened.session, {
        assetFileId: attached.assetFile.id,
        generationProvenance: second,
      })).toThrowError(expect.objectContaining({
        code: 'CORE_MEDIA_GENERATION_PROVENANCE_CONFLICT',
      }));
    } finally {
      opened.session.close();
    }
    const assetFiles = await projectData.listAssetFiles({
      projectName: 'constantinople',
      homeDir,
      owner: { kind: 'project' },
    });
    expect(assetFiles.find((assetFile) => assetFile.id === attached.assetFile.id)?.generationProvenance)
      .toEqual(first);
  });
});
