import type { SceneBeatsContextListReport, SceneBeatsContextReport } from '../../../client/scene-beats/index.js';
import type {
  Scene,
  Screenplay,
  ScreenplaySection,
} from '../../../client/screenplay/index.js';
import type { ProductionLookbook } from '../../../client/visual-language.js';
import { listCastMemberRecords } from '../../database/access/cast-members.js';
import { readActiveSceneBeatsRevisionRecord, toSceneBeatsRevisionSummary } from '../../database/access/scene-beats.js';
import { listLocationRecords } from '../../database/access/locations.js';
import { readLookbookRecordByKind, toLookbook } from '../../database/access/lookbook.js';
import { listPropRecords } from '../../database/access/props.js';
import { readProjectInformationResourceFromDatabase } from '../../database/access/project-information.js';
import { withProject, type ProjectOperationHandle } from '../../project-operation.js';
import type { ReadSceneBeatsContextInput, ReadSceneBeatsContextsInput } from '../../project-data-service-contracts.js';
import { sceneBeatsResourceKeys } from '../../scene-beats/storyboard-status.js';
import { readCanonicalScreenplay } from '../projections/screenplay.js';
import { requireScenesById } from '../scene-selection.js';
import { projectMediaGenerationSceneContext } from '../../media-generation-context/scene-context.js';
import { suggestBeatStoryboards, suggestLookbookMedia, suggestSceneSubjectMedia } from '../../media-generation-context/reference-suggestions.js';
import { GenerationAssetFiles } from '../../media-generation-context/reference-assets.js';
import { readMediaGenerationLookbooks } from '../../media-generation-context/visual-language-context.js';
import type { ProjectFileStore } from '../../project-files/project-file-store.js';

export async function readSceneBeatsContext(
  input: ReadSceneBeatsContextInput,
): Promise<SceneBeatsContextReport> {
  return await withProject(input, (handle) => {
    const screenplay = readCanonicalScreenplay(handle.session);
    const [scene] = requireScenesById(screenplay, [input.sceneId]);
    return projectSceneBeatsContext(handle, screenplay, { scene: scene!, includeVisualReferences: input.includeVisualReferences });
  });
}

/** Scene Beats context for several Scenes in one read; fails naming every id that is not a current Scene. */
export async function readSceneBeatsContexts(
  input: ReadSceneBeatsContextsInput,
): Promise<SceneBeatsContextListReport> {
  return await withProject(input, (handle) => {
    const screenplay = readCanonicalScreenplay(handle.session);
    return {
      scenes: requireScenesById(screenplay, input.sceneIds).map((scene) =>
        projectSceneBeatsContext(handle, screenplay, { scene, includeVisualReferences: input.includeVisualReferences })),
    };
  });
}

function projectSceneBeatsContext(
  { project: projectReference, projectFolder, session, files }: ProjectOperationHandle,
  screenplay: Screenplay,
  input: { scene: Scene; includeVisualReferences?: boolean },
): SceneBeatsContextReport {
  const scene = input.scene;
  const project = readProjectInformationResourceFromDatabase(session);
  const activeRevision = readActiveSceneBeatsRevisionRecord(session, scene.id);
  const activeRevisionId = activeRevision?.id ?? null;
  const subjects = collectSceneSubjectIds(screenplay, scene.id);
  const warnings: SceneBeatsContextReport['warnings'] = [];
  const visualReferences = input.includeVisualReferences
    ? projectVisualReferences({
        session,
        projectFolder,
        files,
        screenplay,
        sceneId: scene.id,
        warnings,
      })
    : undefined;
  return {
    valid: true,
    warnings,
    project: {
      projectName: projectReference.projectName,
      id: projectReference.id,
      projectFolder,
      title: project.title,
      aspectRatio: project.aspectRatio,
      ...(project.logline ? { logline: project.logline } : {}),
      ...(project.synopsis ? { synopsis: project.synopsis } : {}),
      ...(project.premise ? { premise: project.premise } : {}),
      ...(project.primaryGenre ? { primaryGenre: project.primaryGenre } : {}),
      ...(project.secondaryGenres ? { secondaryGenres: project.secondaryGenres } : {}),
      ...(project.tones ? { tones: project.tones } : {}),
      ...(project.themes ? { themes: project.themes } : {}),
    },
    resourceKeys: sceneBeatsResourceKeys({
      sceneId: scene.id,
      sceneBeatsRevisionId: activeRevisionId,
    }),
    sections: collectContainingSections(screenplay, scene.id),
    scene,
    cast: listCastMemberRecords(session)
      .filter((member) => subjects.castMemberIds.has(member.id))
      .map((member) => ({
        id: member.id,
        name: member.name,
        isVoiceOver: member.isVoiceOver,
        ...(member.role ? { role: member.role } : {}),
        ...(member.description ? { description: member.description } : {}),
      })),
    locations: listLocationRecords(session)
      .filter((location) => subjects.locationIds.has(location.id))
      .map((location) => ({
        id: location.id,
        name: location.name,
        ...(location.timePeriod ? { timePeriod: location.timePeriod } : {}),
        ...(location.description ? { description: location.description } : {}),
        ...(location.visualNotes ? { visualNotes: location.visualNotes } : {}),
      })),
    props: listPropRecords(session)
      .filter((prop) => subjects.propIds.has(prop.id))
      .map((prop) => ({
        id: prop.id,
        name: prop.name,
        ...(prop.description ? { description: prop.description } : {}),
        ...(prop.visualNotes ? { visualNotes: prop.visualNotes } : {}),
      })),
    activeLookbook: readActiveLookbookContext(session),
    activeRevision: activeRevision
      ? toSceneBeatsRevisionSummary({
          row: activeRevision,
          activeRevisionId,
        })
      : null,
    ...(visualReferences ? { visualReferences } : {}),
  };
}

function projectVisualReferences(input: {
  session: Parameters<typeof readMediaGenerationLookbooks>[0]['session'];
  projectFolder: string;
  files: ProjectFileStore;
  screenplay: Screenplay;
  sceneId: string;
  warnings: SceneBeatsContextReport['warnings'];
}): NonNullable<SceneBeatsContextReport['visualReferences']> {
  const assetFiles = new GenerationAssetFiles();
  const sceneContext = projectMediaGenerationSceneContext({
    assetFiles,
    session: input.session,
    screenplay: input.screenplay,
    sceneId: input.sceneId,
    warnings: input.warnings,
  });
  const visualLanguage = readMediaGenerationLookbooks({
    assetFiles,
    session: input.session,
    projectFolder: input.projectFolder,
    kinds: ['production', 'storyboard'],
  });
  return {
    visualLanguage,
    suggestedReferences: [
      ...suggestLookbookMedia({ lookbooks: visualLanguage, role: 'appearance', files: input.files, collection: assetFiles, warnings: input.warnings }),
      ...suggestSceneSubjectMedia({ sceneContext, files: input.files, collection: assetFiles, warnings: input.warnings }),
      ...suggestBeatStoryboards({ session: input.session, sceneId: input.sceneId, beatIds: sceneContext.selectedBeatIds, files: input.files, collection: assetFiles, warnings: input.warnings }),
    ],
    assetFiles: assetFiles.values(),
  };
}

function collectContainingSections(
  screenplay: Screenplay,
  sceneId: string,
): ScreenplaySection[] {
  const sectionById = new Map(screenplay.sections.map((section) => [section.id, section]));
  const parentByContentId = new Map(screenplay.structure.map((entry) => [
    entry.content.type === 'scene' ? entry.content.sceneId : entry.content.sectionId,
    entry.parentSectionId,
  ]));
  const sections: ScreenplaySection[] = [];
  let parentId = parentByContentId.get(sceneId);
  while (parentId) {
    const section = sectionById.get(parentId);
    if (!section) {
      break;
    }
    sections.unshift(section);
    parentId = parentByContentId.get(section.id);
  }
  return sections;
}

function collectSceneSubjectIds(screenplay: Screenplay, sceneId: string): {
  castMemberIds: Set<string>;
  locationIds: Set<string>;
  propIds: Set<string>;
} {
  const castMemberIds = new Set<string>();
  const locationIds = new Set<string>();
  const propIds = new Set<string>();
  for (const reference of screenplay.references) {
    if (!('sceneId' in reference.target) || reference.target.sceneId !== sceneId) {
      continue;
    }
    if (reference.subject.type === 'castMember') {
      castMemberIds.add(reference.subject.id);
    } else if (reference.subject.type === 'location') {
      locationIds.add(reference.subject.id);
    } else {
      propIds.add(reference.subject.id);
    }
  }
  return { castMemberIds, locationIds, propIds };
}

function readActiveLookbookContext(
  session: Parameters<typeof readLookbookRecordByKind>[0],
): SceneBeatsContextReport['activeLookbook'] {
  const row = readLookbookRecordByKind(session, 'production');
  if (!row) {
    return null;
  }
  const lookbook = toLookbook(row) as ProductionLookbook;
  const definition = lookbook.definition;
  return {
    id: lookbook.id,
    name: lookbook.name,
    thesis: JSON.stringify(definition.thesis),
    palette: JSON.stringify(definition.palette),
    camera: JSON.stringify(definition.camera),
    toneMood: JSON.stringify(definition.toneMood),
    texture: JSON.stringify(definition.texture),
    composition: JSON.stringify(definition.composition),
    lighting: JSON.stringify(definition.lighting),
  };
}
