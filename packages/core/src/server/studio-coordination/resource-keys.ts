import {
  STUDIO_FDX_EXPORT_RESOURCE_KEY,
  STUDIO_PROJECT_SETTINGS_RESOURCE_KEY,
  type AssetFileOwner,
} from '../../client/index.js';

export function studioProjectShellResourceKey(): string {
  return 'project-shell';
}

export function studioProjectLibraryResourceKey(): string {
  return 'project-library';
}

export function studioProjectCoversResourceKey(): string {
  return 'surface:project:covers';
}

export function projectCoverCandidateResourceKeys(): string[] {
  return [studioProjectCoversResourceKey()];
}

export function projectCoverSelectionResourceKeys(): string[] {
  return [
    studioProjectCoversResourceKey(),
    studioProjectShellResourceKey(),
    studioProjectLibraryResourceKey(),
  ];
}

export function studioProjectInformationResourceKey(): string {
  return 'project-information';
}

export function studioProjectSettingsResourceKey(): string {
  return STUDIO_PROJECT_SETTINGS_RESOURCE_KEY;
}

export function studioTrashResourceKey(): string {
  return 'trash:list';
}

export function studioCastNavigationResourceKey(): string {
  return 'navigation:cast';
}

export function studioCastMemberSurfaceResourceKey(castMemberId: string): string {
  return `surface:castMember:${castMemberId}`;
}

export function studioLocationNavigationResourceKey(): string {
  return 'navigation:locations';
}

export function studioLocationSurfaceResourceKey(locationId: string): string {
  return `surface:location:${locationId}`;
}

export function studioPropNavigationResourceKey(): string {
  return 'navigation:props';
}

export function studioPropSurfaceResourceKey(propId: string): string {
  return `surface:prop:${propId}`;
}

export function studioVisualLanguageInspirationResourceKey(): string {
  return 'surface:visual-language:inspiration';
}

export function studioVisualLanguageInspirationFolderResourceKey(
  folderId: string
): string {
  return `surface:visual-language:inspiration:${folderId}`;
}

export function studioVisualLanguageLookbooksResourceKey(): string {
  return 'surface:visual-language:lookbooks';
}

export function studioVisualLanguageLookbookResourceKey(lookbookId: string): string {
  return `surface:visual-language:lookbook:${lookbookId}`;
}

export function studioStoryArcSurfaceResourceKey(): string {
  return 'surface:story-arc';
}

export function studioScreenplayResourceKey(): string {
  return 'screenplay';
}

export function studioScreenplayStructureResourceKey(): string {
  return 'screenplay:structure';
}

export function studioScreenplayFdxExportResourceKey(): string {
  return STUDIO_FDX_EXPORT_RESOURCE_KEY;
}

export function studioScreenplaySectionResourceKey(sectionId: string): string {
  return `screenplay:section:${sectionId}`;
}

export function studioSceneNarrativeResourceKey(sceneId: string): string {
  return `scene:${sceneId}`;
}

export function studioSceneShotPlansResourceKey(sceneId: string): string {
  return `surface:scene:${sceneId}:shot-plans`;
}

export function studioShotPlanAssetFilesResourceKey(shotPlanId: string): string {
  return `surface:shotPlan:${shotPlanId}:assets`;
}

export function studioSceneVideoGenerationsResourceKey(
  sceneId: string,
): string {
  return `surface:scene:${sceneId}:video-generations`;
}

export function studioSceneBeatsResourceKey(sceneId: string): string {
  return `surface:scene:${sceneId}:beats`;
}

export function studioShotPlanDialogueAudioResourceKey(shotPlanId: string): string {
  return `surface:shotPlan:${shotPlanId}:dialogue-audio`;
}

export function studioSceneBeatsRevisionResourceKey(sceneBeatsRevisionId: string): string {
  return `scene-beats-revision:${sceneBeatsRevisionId}`;
}

export function studioBeatResourceKey(
  sceneBeatsRevisionId: string,
  beatId: string
): string {
  return `scene-beats:${sceneBeatsRevisionId}:beat:${beatId}`;
}

export function studioAssetFileOwnerSurfaceResourceKeys(owner: AssetFileOwner): string[] {
  switch (owner.kind) {
    case 'castMember':
      return [studioCastMemberSurfaceResourceKey(owner.id)];
    case 'location':
      return [studioLocationSurfaceResourceKey(owner.id)];
    case 'prop':
      return [studioPropSurfaceResourceKey(owner.id)];
    case 'lookbook':
      return [studioVisualLanguageLookbookResourceKey(owner.id)];
    case 'sceneBeat':
      return [studioSceneBeatsResourceKey(owner.sceneId)];
    case 'shot':
      return [];
    case 'project':
      return [studioProjectAssetFilesResourceKey()];
    case 'inspirationFolder':
      return [studioVisualLanguageInspirationResourceKey(), studioVisualLanguageInspirationFolderResourceKey(owner.id)];
    case 'scene':
      return [];
  }
}

export function studioProjectAssetFilesResourceKey(): string {
  return 'surface:project:assets';
}

export function studioShotPlanStagingResourceKey(shotPlanId: string): string {
  return `surface:shotPlan:${shotPlanId}:staging`;
}
