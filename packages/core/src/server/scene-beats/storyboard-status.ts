import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type {
  SceneBeats,
  SceneStoryboardStatus,
  SceneStoryboardStatusListReport,
} from '../../client/scene-beats/index.js';
import type { Screenplay } from '../../client/screenplay/index.js';
import {
  readActiveSceneBeatsRevisionRecord,
  readSceneBeats,
  requireSceneBeatsRevisionForScene,
} from '../database/access/scene-beats.js';
import { withProject } from '../project-operation.js';
import { readProjectRecord } from '../database/access/project.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ReadSceneStoryboardStatusInput, ReadSceneStoryboardStatusesInput } from '../project-data-service-contracts.js';
import { readCanonicalScreenplay } from '../screenplay/projections/screenplay.js';
import { requireScenesById } from '../screenplay/scene-selection.js';
import { listAssetFilePageInSession } from '../asset-files/projection.js';
import {
  studioSceneNarrativeResourceKey,
  studioSceneBeatsRevisionResourceKey,
  studioBeatResourceKey,
  studioSceneBeatsResourceKey,
} from '../studio-coordination/resource-keys.js';

export const SCENE_BEATS_RESOURCE_KEY = 'scene-beats';

export async function readSceneStoryboardStatus(
  input: ReadSceneStoryboardStatusInput
): Promise<SceneStoryboardStatus> {
  return await withProject(input, ({ session, projectFolder }) => {
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', 'Project database has no Project row.');
    }
    const screenplay = requireScreenplay(session);
    requireSceneHierarchy(screenplay, input.sceneId);
    const row = requireSceneBeatsRevisionForScene({
      session,
      sceneId: input.sceneId,
      revisionId: input.sceneBeatsRevisionId,
    });
    return readSceneStoryboardStatusFromSession({
      session,
      currentProject: {
        projectName: project.projectName,
        projectId: project.id,
        projectFolder,
      },
      sceneId: input.sceneId,
      sceneBeatsRevisionId: input.sceneBeatsRevisionId,
      sceneBeats: readSceneBeats({ row }),
    });
  });
}

/**
 * Storyboard status for several Scenes in one read, each at its active Scene
 * Beats revision; fails naming every Scene that is missing or has no active
 * revision.
 */
export async function readSceneStoryboardStatuses(
  input: ReadSceneStoryboardStatusesInput
): Promise<SceneStoryboardStatusListReport> {
  return await withProject(input, ({ session, projectFolder }) => {
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', 'Project database has no Project row.');
    }
    const scenes = requireScenesById(requireScreenplay(session), input.sceneIds);
    const revisions = scenes.map((scene) => readActiveSceneBeatsRevisionRecord(session, scene.id));
    const issues = scenes.flatMap((scene, index) => revisions[index]
      ? []
      : [createDiagnosticError('SCENE_BEATS_REVISION_NOT_FOUND', `Scene ${scene.id} has no active Scene Beats revision.`, { path: ['sceneIds', String(index)] })]);
    if (issues.length > 0) {
      throw new ProjectDataError('SCENE_BEATS_REVISION_NOT_FOUND', `${issues.length} Scenes have no active Scene Beats revision.`, {
        issues,
        suggestion: 'Create Scene Beats for those Scenes first, or leave them out.',
      });
    }
    return {
      scenes: scenes.map((scene, index) => readSceneStoryboardStatusFromSession({
        session,
        currentProject: { projectName: project.projectName, projectId: project.id, projectFolder },
        sceneId: scene.id,
        sceneBeatsRevisionId: revisions[index]!.id,
        sceneBeats: readSceneBeats({ row: revisions[index]! }),
      })),
    };
  });
}

export function readDryRunSceneStoryboardStatusFromSession(input: {
  session: Parameters<typeof listAssetFilePageInSession>[0];
  currentProject: { projectName: string; projectId?: string; projectFolder?: string };
  sceneId: string;
  sceneBeatsRevisionId: string;
  sceneBeats: SceneBeats;
  persistedBeatIds: string[];
}): SceneStoryboardStatus {
  const persistedBeatIds = new Set(input.persistedBeatIds);
  return buildSceneStoryboardStatus(input, (beatId) => persistedBeatIds.has(beatId)
    ? listBeatStoryboardAssetFiles(input, beatId)
    : { items: [], selectedAssetFileId: null });
}

export function readSceneStoryboardStatusFromSession(input: {
  session: Parameters<typeof listAssetFilePageInSession>[0];
  currentProject: { projectName: string; projectId?: string; projectFolder?: string };
  sceneId: string;
  sceneBeatsRevisionId: string;
  sceneBeats: SceneBeats;
}): SceneStoryboardStatus {
  return buildSceneStoryboardStatus(input, (beatId) =>
    listBeatStoryboardAssetFiles(input, beatId));
}

function buildSceneStoryboardStatus(
  input: {
    currentProject: { projectName: string; projectId?: string; projectFolder?: string };
    sceneId: string;
    sceneBeatsRevisionId: string;
    sceneBeats: SceneBeats;
  },
  readAssetFiles: (beatId: string) => {
    items: SceneStoryboardStatus['beats'][number]['images'];
    selectedAssetFileId: string | null;
  }
): SceneStoryboardStatus {
  const beats = input.sceneBeats.beats.map((beat) => {
    const page = readAssetFiles(beat.id);
    return {
      beatId: beat.id,
      beatNumber: beat.number,
      images: page.items,
      selectedImageId: page.selectedAssetFileId,
      needsStoryboardImage: page.selectedAssetFileId === null,
      ...(page.selectedAssetFileId === null ? { reason: 'missing' as const } : {}),
    };
  });
  return {
    valid: true,
    warnings: [],
    project: {
      projectName: input.currentProject.projectName,
      id: input.currentProject.projectId,
      projectFolder: input.currentProject.projectFolder,
    },
    resourceKeys: sceneBeatsResourceKeys({
      sceneId: input.sceneId,
      sceneBeatsRevisionId: input.sceneBeatsRevisionId,
      beatIds: beats.map((beat) => beat.beatId),
    }),
    sceneId: input.sceneId,
    sceneBeatsRevisionId: input.sceneBeatsRevisionId,
    beats,
    missingBeatIds: beats
      .filter((beat) => beat.selectedImageId === null)
      .map((beat) => beat.beatId),
    readyBeatIds: beats
      .filter((beat) => beat.selectedImageId !== null)
      .map((beat) => beat.beatId),
  };
}

function listBeatStoryboardAssetFiles(
  input: {
    session: Parameters<typeof listAssetFilePageInSession>[0];
    sceneId: string;
  },
  beatId: string
) {
  return listAssetFilePageInSession(input.session, {
    owner: { kind: 'sceneBeat', sceneId: input.sceneId, beatId },
    type: 'scene_storyboard_image',
  });
}

export function sceneBeatsResourceKeys(input: {
  sceneId: string;
  sceneBeatsRevisionId?: string | null;
  beatIds?: string[];
}): string[] {
  return [
    studioSceneBeatsResourceKey(input.sceneId),
    SCENE_BEATS_RESOURCE_KEY,
    ...(input.sceneBeatsRevisionId ? [studioSceneBeatsRevisionResourceKey(input.sceneBeatsRevisionId)] : []),
    ...(input.sceneBeatsRevisionId
      ? (input.beatIds ?? []).map(
          (beatId) => studioBeatResourceKey(input.sceneBeatsRevisionId as string, beatId)
        )
      : []),
    studioSceneNarrativeResourceKey(input.sceneId),
  ];
}

function requireScreenplay(
  session: Parameters<typeof readCanonicalScreenplay>[0]
): Screenplay {
  return readCanonicalScreenplay(session);
}

function requireSceneHierarchy(
  screenplay: Screenplay,
  sceneId: string
): void {
  if (screenplay.scenes.some((scene) => scene.id === sceneId)) {
    return;
  }
  throw new ProjectDataError(
    'PROJECT_DATA326',
    `Scene was not found: ${sceneId}.`,
    {
      suggestion:
        'Use a Scene id from the Screenplay structure resource.',
    }
  );
}
