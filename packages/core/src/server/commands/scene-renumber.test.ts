import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ScreenplayInput } from '../../client/screenplay/index.js';
import { createDeterministicIdGenerator, createProjectDataService } from '../index.js';
import { openProjectSession } from '../database/lifecycle/active-session.js';
import { sceneBeatsRevisions, sceneBeatsState } from '../schema/index.js';
import { createBlankMovieProject, writeConfig } from '../testing/project-data-fixtures.js';

describe('scene number renumbering', () => {
  let homeDir: string;
  let projectData = createProjectDataService();

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-scene-renumber-test-'));
    await writeConfig(homeDir, path.join(homeDir, 'projects'));
    projectData = createProjectDataService();
  });

  async function numbers(projectName: string): Promise<string[]> {
    const structure = await projectData.readScreenplayStructure({ projectName, homeDir });
    return structure.orderedSceneIds.map((sceneId) =>
      structure.screenplay.scenes.find((scene) => scene.id === sceneId)!.productionNumber!
    );
  }

  async function draftWithDeletedFirstScene(): Promise<string | undefined> {
    const created = await createBlankMovieProject({ homeDir, projectData });
    if (!created) {
      return undefined;
    }
    const projectName = created.projectName;
    await projectData.createScreenplay({
      projectName,
      homeDir,
      screenplay: twoSceneScreenplay(),
      idGenerator: createDeterministicIdGenerator(),
    });
    const structure = await projectData.readScreenplayStructure({ projectName, homeDir });
    await projectData.applyScreenplayOperations({
      projectName,
      homeDir,
      operations: [
        { operation: 'scene.delete', scene: { id: structure.orderedSceneIds[0]! } },
        {
          operation: 'scene.add',
          scene: { key: 'scene-three', heading: 'EXT. YARD - DAY', blocks: [] },
          structureEntryKey: 'scene-three-entry',
          placement: { at: 'end' },
        },
      ],
    });
    return projectName;
  }

  it('numbers Scenes 1 to N and lets later Scenes follow on', async () => {
    const projectName = await draftWithDeletedFirstScene();
    if (!projectName) {
      return;
    }
    expect(await numbers(projectName)).toEqual(['2', '3']);

    const report = await projectData.renumberSceneProductionNumbers({ projectName, homeDir });

    expect(report).toMatchObject({ applied: true, warnings: [] });
    expect(report.changes.map((change) => [change.previousNumber, change.productionNumber]))
      .toEqual([['2', '1'], ['3', '2']]);
    expect(await numbers(projectName)).toEqual(['1', '2']);

    await projectData.applyScreenplayOperations({
      projectName,
      homeDir,
      operations: [{
        operation: 'scene.add',
        scene: { key: 'scene-four', heading: 'INT. CELLAR - NIGHT', blocks: [] },
        structureEntryKey: 'scene-four-entry',
        placement: { at: 'end' },
      }],
    });
    expect(await numbers(projectName)).toEqual(['1', '2', '3']);

    const again = await projectData.renumberSceneProductionNumbers({ projectName, homeDir });
    expect(again).toMatchObject({ applied: false, changes: [], warnings: [] });
  });

  it('restoring the revision before a renumber puts the old numbers back', async () => {
    const projectName = await draftWithDeletedFirstScene();
    if (!projectName) {
      return;
    }
    const before = await projectData.listScreenplayRevisions({ projectName, homeDir });
    await projectData.renumberSceneProductionNumbers({ projectName, homeDir });
    expect(await numbers(projectName)).toEqual(['1', '2']);

    await projectData.restoreScreenplayRevision({
      projectName,
      homeDir,
      revisionId: before.revisions[0]!.id,
    });
    expect(await numbers(projectName)).toEqual(['2', '3']);
  });

  it('warns instead of renumbering Scenes with Beats until forced', async () => {
    const projectName = await draftWithDeletedFirstScene();
    if (!projectName) {
      return;
    }
    const structure = await projectData.readScreenplayStructure({ projectName, homeDir });
    const sceneWithBeats = structure.orderedSceneIds[0]!;
    const { session } = await openProjectSession({ projectName, homeDir });
    try {
      const now = new Date().toISOString();
      session.db.insert(sceneBeatsRevisions).values({
        id: 'scene_beats_revision_test', sceneId: sceneWithBeats, document: '{}', createdAt: now, updatedAt: now,
      }).run();
      session.db.insert(sceneBeatsState).values({
        sceneId: sceneWithBeats, activeRevisionId: 'scene_beats_revision_test', createdAt: now, updatedAt: now,
      }).run();
    } finally {
      session.close();
    }

    const warned = await projectData.renumberSceneProductionNumbers({ projectName, homeDir });
    expect(warned.applied).toBe(false);
    expect(warned.warnings).toEqual([expect.objectContaining({
      code: 'SCREENPLAY_SCENE_RENUMBER_HAS_PRODUCTION_WORK',
      severity: 'warning',
      message: expect.stringMatching(/^Nothing was renumbered\. 1 Scene/),
    })]);
    expect(await numbers(projectName)).toEqual(['2', '3']);

    const forced = await projectData.renumberSceneProductionNumbers({ projectName, homeDir, force: true });
    expect(forced.applied).toBe(true);
    expect(forced.warnings[0]!.message).toMatch(/^All Scenes were renumbered/);
    expect(await numbers(projectName)).toEqual(['1', '2']);
  });
});

function twoSceneScreenplay(): ScreenplayInput {
  return {
    opening: [],
    scenes: [
      { key: 'scene-one', heading: 'INT. WORKSHOP - NIGHT', blocks: [] },
      { key: 'scene-two', heading: 'INT. FORGE - NIGHT', blocks: [] },
    ],
    sections: [],
    structure: [
      { key: 'scene-one-entry', content: { type: 'scene', scene: { key: 'scene-one' } }, position: 0 },
      { key: 'scene-two-entry', content: { type: 'scene', scene: { key: 'scene-two' } }, position: 1 },
    ],
    references: [],
  };
}
