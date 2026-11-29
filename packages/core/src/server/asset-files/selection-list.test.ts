import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProjectDataService } from '../project-data-service.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';

describe('Asset selection lists', () => {
  const projectData = createProjectDataService();
  let project: { projectName: string; homeDir: string };
  let profiles: string[];
  let hero: string;

  beforeEach(async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-selection-list-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    const created = await createSampleMovieProject({ projectData, homeDir });
    if (!created) {
      throw new Error('Expected a sample Project.');
    }
    project = { projectName: 'constantinople', homeDir };
    await fs.mkdir(path.join(created.projectPath, 'tmp'), { recursive: true });
    await fs.writeFile(path.join(created.projectPath, 'tmp', 'image.png'), 'image');
    const attach = async (purpose: 'cast.profile' | 'location.hero', target: { kind: 'castMember' | 'location'; id: string }) =>
      (await projectData.attachGenerationMedia({ ...project, purpose, target, sourceProjectRelativePath: 'tmp/image.png', providerCatalog: FICTIONAL_PROVIDER_CATALOG })).assetFile.id;
    profiles = [
      await attach('cast.profile', { kind: 'castMember', id: 'cast_test0002' }),
      await attach('cast.profile', { kind: 'castMember', id: 'cast_test0002' }),
    ];
    hero = await attach('location.hero', { kind: 'location', id: 'location_test0001' });
  });

  const selected = async (owner: { kind: 'castMember' | 'location'; id: string }) =>
    (await projectData.listAssetFilePage({ ...project, owner })).selectedAssetFileId;

  it('M2: makes every selection of the list in one write, in list order', async () => {
    const report = await projectData.selectAssetFiles({
      ...project,
      document: { selections: [
        { target: 'cast:cast_test0002', assetFile: profiles[1] },
        { target: 'location:location_test0001', assetFile: hero },
      ] },
    });

    expect(report).toMatchObject({
      valid: true,
      warnings: [],
      project: { projectName: 'constantinople' },
      selections: [
        { target: { kind: 'castMember', id: 'cast_test0002' }, selectedAssetFileId: profiles[1] },
        { target: { kind: 'location', id: 'location_test0001' }, selectedAssetFileId: hero },
      ],
    });
    expect(report.resourceKeys).toEqual(expect.arrayContaining(['surface:castMember:cast_test0002']));
    expect(await selected({ kind: 'castMember', id: 'cast_test0002' })).toBe(profiles[1]);
    expect(await selected({ kind: 'location', id: 'location_test0001' })).toBe(hero);
  });

  it('reports every invalid selection at once and selects nothing', async () => {
    const before = await selected({ kind: 'castMember', id: 'cast_test0002' });
    const error = await projectData.selectAssetFiles({
      ...project,
      document: { selections: [
        { target: 'cast:cast_test0002', assetFile: profiles[1] },
        { target: 'nonsense', assetFile: profiles[1] },
        { target: 'location:location_test0001', assetFile: profiles[0] },
        { target: 'cast:cast_test0002', assetFile: profiles[0] },
        { target: 'shot:shot_missing', assetFile: hero, note: 'extra' },
      ] },
    }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'CORE_ASSET_SELECTION_LIST_INVALID' });
    const paths = (error as { issues: { location: { path: string[] } }[] }).issues.map((issue) => issue.location.path.slice(0, 2).join('.'));
    expect(paths).toEqual(['selections.4', 'selections.1', 'selections.2', 'selections.3']);
    expect(await selected({ kind: 'castMember', id: 'cast_test0002' })).toBe(before);
    expect(await selected({ kind: 'location', id: 'location_test0001' })).toBe(hero);
  });

  it('refuses a document that is not a selection list', async () => {
    for (const document of [{}, { selections: [] }, { selections: [{ target: 'project' }] }, []]) {
      await expect(projectData.selectAssetFiles({ ...project, document }), JSON.stringify(document))
        .rejects.toMatchObject({ code: 'CORE_ASSET_SELECTION_LIST_INVALID' });
    }
  });
});
