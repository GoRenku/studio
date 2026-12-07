import type {
  MediaGenerationPreviewResource,
  LookbookSection,
  Lookbook,
  LookbookResource,
  ProductionLookbook,
  StoryboardLookbook,
  ProjectRelativePath,
  ProjectLibrary,
  ProjectSettingsDocument,
} from '@gorenku/studio-core/client';
import { DEFAULT_PROJECT_SETTINGS } from '@gorenku/studio-core/server';
import type { CreateProjectsRouteOptions } from '../routes/projects.js';
import {
  fixtureCastMember,
  fixtureScreenplay,
  makeAssetFile,
  makeProject,
  makeProjectShell,
} from './route-fixtures.js';

export function fakeProjectDataService(): NonNullable<
  CreateProjectsRouteOptions['projectData']
> {
  const project = makeProject();
  const library: ProjectLibrary = {
    storageRoot: '/tmp/renku',
    projects: [
      {
        projectName: project.projectName,
        title: project.title,
        folderPath: '/tmp/renku/constantinople',
        coverImage: project.coverImage,
        counts: project.counts,
        validationError: null,
      },
    ],
  };

  return {
    async readFdxUpdateStatus() { return { state: 'notApplicable' }; },
    async readShotPlanPrevis() { throw new Error('No Previs fixture.'); },
    async readShotPlanStaging() { throw new Error('No staging fixture.'); },
    async writeShotPlanStaging() { throw new Error('No staging fixture.'); },
    async recordShotPlanStaging() { throw new Error('No staging fixture.'); },
    async writeLocationSetLayout() { throw new Error('No set layout fixture.'); },
    async writeCastStandIn() { throw new Error('No stand-in fixture.'); },
    async writePropStandIn() { throw new Error('No stand-in fixture.'); },
    async readShotPlanClips() { throw new Error('No raw clip fixture.'); },
    async createShotPlanClip() { throw new Error('No raw clip fixture.'); },
    async selectShotPlanClipTake() { throw new Error('No raw clip fixture.'); },
    async updateShotPlanClipTake() { throw new Error('No raw clip fixture.'); },
    async prepareFdxExportFolder() { throw new Error('No FDX export fixture.'); },
    async readFdxExportFile() { throw new Error('No FDX export fixture.'); },
    async replaceFdxExportFile() { throw new Error('No FDX export fixture.'); },
    async reviewFdxUpdate() { throw new Error('No FDX review fixture.'); },
    async applyFdxUpdate() { throw new Error('No FDX apply fixture.'); },
    async uploadScreenplaySupportingMaterial() {
      throw new Error('No supporting upload in this fixture.');
    },
    async listProjectSupportingFiles() {
      return { items: [], nextCursor: null };
    },
    async readProjectSupportingFileInformation() {
      throw new Error('No supporting file in this fixture.');
    },
    async resolveProjectSupportingFile() {
      throw new Error('No supporting file in this fixture.');
    },
    async discardProjectSupportingFile() {
      throw new Error('No supporting file in this fixture.');
    },
    async createMovieProject(input) {
      return {
        projectName: input.projectName,
        projectPath: `/tmp/renku/${input.projectName}`,
        databasePath: `/tmp/renku/${input.projectName}/.renku/project.sqlite`,
        created: {
          languages: 1,
          castMembers: 0,
          locations: 0,
          props: 0,
          acts: 0,
          sequences: 0,
          scenes: 0,
        },
        warnings: [],
      };
    },
    async deleteProject(input) {
      return {
        projectName: input.projectName,
        projectPath: `/tmp/renku/${input.projectName}`,
        deleted: true,
      };
    },
    async listLibrary() {
      return library;
    },
    async readProject() {
      return project;
    },
    async readProjectShell() {
      return makeProjectShell(project);
    },
    async openProjectInStudio() {
      return makeProjectShell(project);
    },
    async readProjectInformationResource() {
      return {
        title: project.title,
        aspectRatio: project.aspectRatio,
        logline: project.logline,
        languages: makeProjectShell(project).languages,
      };
    },
    async cleanProjectTemporaryFiles() { return { removedFiles: 0, removedBytes: 0 }; },
    async readProjectSettings() {
      return projectSettingsResource(project.id, project.projectName);
    },
    async replaceProjectSettings(input) {
      return {
        resource: {
          project: { id: project.id, name: project.projectName },
          settings: input.settings as ProjectSettingsDocument,
        },
        resourceKeys: ['project-settings'],
      };
    },
    async patchProjectInformation() {
      return {
        title: project.title,
        aspectRatio: project.aspectRatio,
        logline: project.logline,
        languages: makeProjectShell(project).languages,
      };
    },
    async resolveProjectAssetFileById(input) {
      const assetFile = makeAssetFile(input.assetFileId);
      return {
        assetFile,
        delivery: { kind: 'localFile', absolutePath: '/tmp/renku/constantinople/cast/reference.png' },
      };
    },
    async listAssetFiles() {
      return [makeAssetFile('asset_cast_reference')];
    },
    async listCastVoices() {
      return { voices: [] };
    },
    async readCastVoice() {
      throw new Error('Cast Voice fixture was not configured.');
    },
    async removeCastVoice(input) {
      return {
        project: {
          id: project.id,
          projectName: project.projectName,
        },
        removed: {
          castMemberId: input.castMemberId,
          voiceId: input.voiceIdOrName,
          sampleAssetFileId: 'asset_voice_sample',
        },
        changes: [
          {
            type: 'castVoice.removed' as const,
            castMemberId: input.castMemberId,
            voiceId: input.voiceIdOrName,
          },
        ],
        resourceKeys: [`surface:castMember:${input.castMemberId}`],
      };
    },
    async listAssetFilePage() {
      return {
        items: [makeAssetFile('asset_cast_reference')],
        nextCursor: null,
        selectedAssetFileId: null,
      };
    },
    async listSceneShotPlans(input) {
      return {
        valid: true,
        project: {
          id: project.id,
          projectName: project.projectName,
          projectFolder: '/tmp/renku/constantinople',
        },
        shotPlans: [],
        warnings: [],
        resourceKeys: [`surface:scene:${input.sceneId}:shot-plans`],
      };
    },
    async listSceneShotPlanVideoGenerations(input) {
      return {
        sceneId: input.sceneId,
        groups: [],
        resourceKeys: [
          `surface:scene:${input.sceneId}:video-generations`,
        ],
      };
    },
    async readShotPlan() {
      throw new Error('Shot Plan fixture was not configured.');
    },
    async readShotPlanAssetFiles(input) {
      return {
        shotPlan: { id: input.shotPlanId, sceneId: 'scene_opening', title: 'Opening' },
        groups: [],
        resourceKeys: [`surface:shotPlan:${input.shotPlanId}:assets`],
      };
    },
    async discardShotPlanAssetFile() {
      return makeRecoverableMutationReport({
        changeType: 'shotPlan.assetDiscarded',
        itemId: 'asset_image',
        resourceKeys: [],
      });
    },
    async deleteShotPlan() {
      throw new Error('Shot Plan deletion fixture was not configured.');
    },
    async listCastNavigation() {
      return makeProjectShell(project).navigation.cast;
    },
    async listLocationNavigation() {
      return makeProjectShell(project).navigation.locations;
    },
    async readSceneDesignResource() {
      return {
        scene: {
          scene: fixtureScreenplay.scenes[0]!,
          references: [],
        },
        assetFilePage: { items: [], nextCursor: null, selectedAssetFileId: null },
      };
    },
    async readStudioSelectionContext(input) {
      return {
        valid: true,
        selection: input.selection,
        context: { surface: 'project-information' },
        resourceKeys: ['project-information'],
      };
    },
    async readCastOverviewResource() {
      return { cast: makeProjectShell(project).navigation.cast };
    },
    async readCastMemberResource() {
      return { castMember: fixtureCastMember, voices: [], characterArc: { kind: 'notWritten' as const, screenplayAnalyzed: false } };
    },
    async readCastMemberCharacterArcResource() {
      throw new Error('Character arc resource is not available in the fake project data service.');
    },
    async updateCastMemberVoiceOverStatus() {
      return fixtureCastMember;
    },
    async readLocationOverviewResource() {
      return { locations: makeProjectShell(project).navigation.locations };
    },
    async readLocationResource() {
      return {
        selectedWorld: null,
        location: {
          id: 'location_test',
          handle: 'location-test',
          name: 'Location',
        },
      };
    },
    async readPropOverviewResource() {
      return { props: makeProjectShell(project).navigation.props };
    },
    async readPropResource() {
      return {
        prop: {
          id: 'prop_test',
          handle: 'prop-test',
          name: 'Prop',
        },
      };
    },
    async readProductionPathResource() {
      return {
        stages: [
          { id: 'screenplay' as const, status: 'complete' as const, progress: { done: 3, total: 3 } },
          { id: 'screenplayAnalysis' as const, status: 'notStarted' as const, progress: null },
        ],
        nextStageId: 'screenplayAnalysis' as const,
      };
    },
    async readStoryArcResource() {
      return {
        project: { title: project.title },
        scenes: fixtureScreenplay.scenes.map(({ id, productionNumber, heading, title }) => ({
          id,
          productionNumber,
          heading,
          title,
        })),
        activeAnalysis: null,
        timeline: null,
        activeAnalysisFreshness: 'current',
        needsRefresh: false,
        freshnessHelp: null,
      };
    },
    async readScreenplayStructure() {
      return {
        screenplay: fixtureScreenplay,
        orderedSceneIds: ['scene_opening'],
      };
    },
    async readScreenplaySection() {
      return {
        section: fixtureScreenplay.sections[0]!,
        structure: fixtureScreenplay.structure,
        orderedSceneIds: ['scene_opening'],
      };
    },
    async readScreenplayScene() {
      return {
        scene: fixtureScreenplay.scenes[0]!,
        references: [],
      };
    },
    async readShotPlanDialogueAudio() {
      return { shotPlan: { id: 'shot_plan_1', sceneId: 'scene_opening', title: 'Plan' }, takes: [], lines: [], resourceKeys: [] };
    },
    async readMediaGenerationPreview() { return generationPreviewResource(); },
    async updateMediaGenerationPreviewPrompt() { return generationPreviewResource(); },
    async readAssetFileMediaGenerationRequest() { return { ...generationPreviewResource(), documentPath: undefined, editable: false }; },
    async discardShotPlanDialogueAudioTake() {
      return { valid: true, warnings: [], resource: { shotPlan: { id: 'shot_plan_1', sceneId: 'scene_opening', title: 'Plan' }, takes: [], lines: [], resourceKeys: [] }, resourceKeys: [] };
    },
    async selectShotPlanDialogueAudioTake() {
      return { valid: true, warnings: [], resource: { shotPlan: { id: 'shot_plan_1', sceneId: 'scene_opening', title: 'Plan' }, takes: [], lines: [], resourceKeys: [] }, resourceKeys: [] };
    },
    async clearShotPlanDialogueAudioTakeSelection() {
      return { valid: true, warnings: [], resource: { shotPlan: { id: 'shot_plan_1', sceneId: 'scene_opening', title: 'Plan' }, takes: [], lines: [], resourceKeys: [] }, resourceKeys: [] };
    },
    async resolveShotPlanDialogueAudioTakeFile() {
      throw new Error('No dialogue audio fixture file.');
    },
    async selectDefaultCastVoice() {
      return { valid: true, warnings: [], project: { id: project.id, projectName: project.projectName }, castMemberId: 'cast_urban', selectedCastVoiceId: 'cast_voice_1', voices: [], resourceKeys: [] };
    },
    async readCastCastingResource(input) {
      return {
        castMember: { id: input.castMemberId, name: fixtureCastMember.name },
        scenes: [{ id: 'scene_opening', productionNumber: '1', heading: 'EXT. THEODOSIAN WALLS - DAWN' }],
        looks: [],
        costumes: [],
        characterSheets: [],
      };
    },
    async setCastingCandidateStatus(input) {
      return {
        valid: true,
        warnings: [],
        project: { id: project.id, projectName: project.projectName },
        resourceKeys: [`surface:castMember:${fixtureCastMember.id}`],
        candidate: { assetFileId: input.assetFileId, roundId: 'round_1', status: input.status, modelKey: 'lumen' },
      };
    },
    async readSceneBeatsResource() {
      return {
        scene: {
          scene: fixtureScreenplay.scenes[0]!,
          references: [],
        },
        sections: fixtureScreenplay.sections,
        projectAspectRatio: '16:9',
        activeRevisionId: 'scene_beats_revision_opening',
        activeRevision: null,
        storyboardImagesByBeatId: {},
        castMemberLabels: {},
        castMemberImages: {},
        locationLabels: {},
        propLabels: {},
      };
    },
    async readSceneStoryboardStatus(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: project.projectName, id: project.id },
        resourceKeys: [],
        sceneId: input.sceneId,
        sceneBeatsRevisionId: input.sceneBeatsRevisionId,
        beats: [],
        missingBeatIds: [],
        readyBeatIds: [],
      };
    },
    async selectSceneStoryboardImageCandidate(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: project.projectName, id: project.id, projectFolder: '/tmp/renku/constantinople' },
        target: { kind: 'sceneBeat' as const, sceneId: input.sceneId, beatId: input.beatId },
        selectedAssetFileId: input.assetFileId,
        resourceKeys: [],
      };
    },
    async discardSceneStoryboardImageCandidate() {
      return makeRecoverableMutationReport({
        changeType: 'sceneBeat.storyboardImageDiscarded',
        itemId: 'asset_storyboard',
        resourceKeys: [],
      });
    },
    async readScreenplayBeatGalleryResource() {
      return {
        projectAspectRatio: '16:9',
        scenes: [],
      };
    },
    async selectAssetFile(input) {
      return {
        valid: true,
        warnings: [],
        project: {
          id: project.id,
          projectName: project.projectName,
          projectFolder: '/tmp/renku/constantinople',
        },
        target: input.target,
        selectedAssetFileId: input.assetFileId,
        resourceKeys: [],
      };
    },
    async clearAssetFileSelection(input) {
      return {
        valid: true,
        warnings: [],
        project: {
          id: project.id,
          projectName: project.projectName,
          projectFolder: '/tmp/renku/constantinople',
        },
        target: input.target,
        selectedAssetFileId: null,
        resourceKeys: [],
      };
    },
    async discardAssetFile(input) {
      return makeRecoverableMutationReport({
        changeType: 'asset.discarded',
        itemId: input.assetFileId,
        resourceKeys: [],
      });
    },
    async listTrash() {
      return {
        valid: true as const,
        warnings: [],
        project: { id: project.id, projectName: project.projectName },
        items: [],
        resourceKeys: ['trash:list'],
      };
    },
    async restoreTrashItem(input) {
      return makeRecoverableMutationReport({
        changeType: 'trash.restored',
        itemId: input.trashItemId,
        resourceKeys: ['trash:list'],
      });
    },
    async previewGarbageCollection() {
      return {
        valid: true as const,
        warnings: [],
        project: { id: project.id, projectName: project.projectName },
        confirmationToken: 'sha256:test',
        items: [],
        files: [],
        resourceKeys: ['trash:list'],
      };
    },
    async emptyTrash() {
      return {
        valid: true as const,
        warnings: [],
        project: { id: project.id, projectName: project.projectName },
        confirmationToken: 'sha256:test',
        items: [],
        files: [],
        dryRun: false,
        operationId: 'trash_operation_test0001',
        manifestProjectRelativePath:
          '.renku/trash/emptied/trash_operation_test0001/manifest.json',
        resourceKeys: ['trash:list'],
      };
    },
    async readInspirationResource() {
      return { folders: { items: [], nextCursor: null } };
    },
    async readInspirationFolder() {
      return {
        folder: {
          id: 'inspiration_folder_test0001',
          name: 'Reference',
          projectRelativePath: 'visual-language/inspiration/reference' as never,
        },
        images: [],
        analysis: null,
      };
    },
    async createInspirationFolder(input) {
      return {
        ...makeVisualLanguageCommandReport('inspirationFolder.created'),
        folder: {
          id: 'inspiration_folder_test0001',
          name: input.name,
          projectRelativePath: 'visual-language/inspiration/reference' as never,
        },
      };
    },
    async renameInspirationFolder(input) {
      return {
        ...makeVisualLanguageCommandReport('inspirationFolder.renamed'),
        folder: {
          id: input.folderId,
          name: input.name,
          projectRelativePath: 'visual-language/inspiration/reference' as never,
        },
      };
    },
    async reorderInspirationFolders() {
      return {
        ...makeVisualLanguageCommandReport('inspirationFolder.reordered'),
        folders: { items: [], nextCursor: null },
      };
    },
    async deleteInspirationFolder(input) {
      return {
        ...makeVisualLanguageCommandReport('inspirationFolder.deleted'),
        folderId: input.folderId,
      };
    },
    async writeInspirationImage() {
      return {
        ...makeVisualLanguageCommandReport('inspirationImage.written'),
        resource: {
          folder: {
            id: 'inspiration_folder_test0001',
            name: 'Reference',
            projectRelativePath: 'visual-language/inspiration/reference' as never,
          },
          images: [],
          analysis: null,
        },
      };
    },
    async deleteInspirationImage() {
      return {
        ...makeVisualLanguageCommandReport('inspirationImage.deleted'),
        resource: {
          folder: {
            id: 'inspiration_folder_test0001',
            name: 'Reference',
            projectRelativePath: 'visual-language/inspiration/reference' as never,
          },
          images: [],
          analysis: null,
        },
      };
    },
    async readInspirationAnalysis(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        folder: {
          id: input.folderId,
          name: 'Reference',
          projectRelativePath: 'visual-language/inspiration/reference' as never,
          absolutePath: '/tmp/reference',
        },
        analysis: null,
        resourceKeys: [],
      };
    },
    async validateInspirationAnalysis(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        folder: {
          id: input.folderId,
          name: 'Reference',
          projectRelativePath: 'visual-language/inspiration/reference' as never,
          absolutePath: '/tmp/reference',
        },
        resourceKeys: [],
      };
    },
    async writeInspirationAnalysis(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        changes: [{ type: 'inspirationAnalysis.upserted', folderId: input.folderId }],
        folder: {
          id: input.folderId,
          name: 'Reference',
          projectRelativePath: 'visual-language/inspiration/reference' as never,
          absolutePath: '/tmp/reference',
        },
        analysis: { folderId: input.folderId, ...input.document.analysis },
        resourceKeys: [],
      };
    },
    async readProjectLookbooks() {
      const production = makeLookbookResource('production');
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        production,
        storyboard: null,
        resourceKeys: [],
      };
    },
    async readProductionLookbook() {
      return makeLookbookResource('production');
    },
    async readStoryboardLookbook() {
      return makeLookbookResource('storyboard');
    },
    async writeProductionLookbook() {
      return makeLookbookWriteReport({
        lookbook: makeLookbook('lookbook_test0001'),
      });
    },
    async writeStoryboardLookbook() {
      return makeLookbookWriteReport({
        lookbook: makeStoryboardLookbook('lookbook_storyboard_test0001'),
      });
    },
    async validateProductionLookbook() {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        sourceInspirationFolders: [],
        resourceKeys: [],
      };
    },
    async validateStoryboardLookbook() {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        sourceInspirationFolders: [],
        resourceKeys: [],
      };
    },
    async setLookbookSourceInspirations(input) {
      return makeLookbookWriteReport({
        lookbook: makeLookbook(input.lookbookId),
      });
    },
    async listLookbookSourceInspirations(input) {
      return {
        valid: true,
        warnings: [],
        project: { projectName: 'test-project' },
        lookbookId: input.lookbookId,
        sourceInspirationFolders: [],
        resourceKeys: [],
      };
    },
    async attachGenerationMedia(input) {
      if (!input.target) { throw new Error('This fixture requires an explicit media target.'); }
      const assetFile = makeAssetFile('asset_generated');
      return {
        valid: true,
        purpose: input.purpose,
        target: input.target,
        assetFile,
        generationProvenance: null,
        resourceKeys: [],
        project: {
          projectName: project.projectName,
          id: project.id,
          projectFolder: '/tmp/renku/constantinople',
        },
      };
    },
    async deleteLookbookImage() {
      return makeLookbookImageMutationReport('lookbook_test0001');
    },
    async deleteLookbookSheet() {
      return makeLookbookSheetMutationReport('lookbook_test0001');
    },
    async setLookbookImagePlacement(input) {
      return makeLookbookImageMutationReport('lookbook_test0001', {
        ...makeLookbookImage(input.imageId),
        sections: input.sections,
      });
    },
  };
}

function projectSettingsResource(id: string, name: string) {
  return {
    project: { id, name },
    settings: structuredClone(DEFAULT_PROJECT_SETTINGS),
  };
}

function makeLookbook(id: string, name = 'Lookbook') {
  return {
    id,
    name,
    kind: 'production' as const,
    definition: {
      thesis: {
        statement: 'The movie favors pressure over spectacle.',
        principles: ['Use negative space as pressure.'],
      },
      palette: {
        description: 'Steel and ember tones.',
        colors: [{ hex: '#334455', name: 'Siege steel', meaning: 'Pressure.' }],
        observations: [{ text: 'Warmth appears near human labor.' }],
      },
      toneMood: {
        tone: 'controlled dread',
        moodTags: ['tense'],
        description: 'Held shadows and practical highlights.',
      },
      composition: {
        description: 'Orderly compositions tighten around decisions.',
        patterns: [{ name: 'Map pressure', description: 'Tables compress depth.' }],
      },
      lighting: {
        description: 'Practical pools of warm light.',
        patterns: [{ name: 'Lamp islands', description: 'Oil lamps isolate faces.' }],
      },
      texture: {
        description: 'Stone, smoke, and worn metal.',
        observations: [{ text: 'Fine surface texture stays visible.' }],
      },
      camera: {
        description: 'Patient and observant.',
        movement: [{ name: 'Slow push', description: 'Push in when decisions harden.' }],
        motion: [{ name: 'Held labor', description: 'Blocking moves with weight.' }],
        framing: [{ name: 'Measured distance', description: 'Close-ups are earned.' }],
      },
    },
  };
}

function makeStoryboardLookbook(id: string, name = 'Storyboard Lookbook') {
  return {
    id,
    name,
    kind: 'storyboard' as const,
    definition: {
      styleBrief: { text: 'Graphite boards with clear staging.' },
      lineAndFinish: { text: 'Loose construction under crisp accents.' },
      valueAndAccent: { text: 'Soft values with restrained warmth.' },
      guardrails: { text: 'Keep action and silhouettes legible.' },
    },
  };
}

function makeLookbookResource(kind: 'production'): LookbookResource & { lookbook: ProductionLookbook };
function makeLookbookResource(kind: 'storyboard'): LookbookResource & { lookbook: StoryboardLookbook };
function makeLookbookResource(kind: 'production' | 'storyboard'): LookbookResource {
  const lookbook = kind === 'production'
    ? makeLookbook('lookbook_test0001')
    : makeStoryboardLookbook('lookbook_storyboard_test0001');
  return {
    valid: true as const,
    warnings: [],
    project: { projectName: 'test-project' },
    lookbook,
    sourceInspirationFolders: [],
    selectedImageId: null,
    images: [],
    sheets: kind === 'production' ? [makeLookbookSheet('lookbook_sheet_test0001')] : [],
    imagesBySection: {
      thesis: [],
      palette: [],
      toneMood: [],
      composition: [],
      lighting: [],
      texture: [],
      camera: [],
      styleBrief: [],
      lineAndFinish: [],
      valueAndAccent: [],
      guardrails: [],
    },
    imagesByPoint: {},
    resourceKeys: [],
  };
}

function makeLookbookImage(id: string) {
  return {
    id,
    lookbookId: 'lookbook_test0001',
    lookbookKind: 'production' as const,
    assetFile: {
      ...makeAssetFile('asset_lookbook_image'),
      owner: { kind: 'lookbook' as const, id: 'lookbook_test0001' },
      type: 'lookbook_image',
      title: 'Lookbook image',
      files: [],
    },
    sections: [] as LookbookSection[],
  };
}

function makeLookbookSheet(id: string) {
  return {
    id,
    lookbookId: 'lookbook_test0001',
    lookbookKind: 'production' as const,
    assetFile: {
      ...makeAssetFile('asset_lookbook_sheet'),
      owner: { kind: 'lookbook' as const, id: 'lookbook_test0001' },
      type: 'lookbook_sheet',
      title: 'Lookbook sheet',
      id: 'asset_file_lookbook_sheet', projectRelativePath:
            'generated/media/lookbook-sheet.png' as ProjectRelativePath, mediaKind: 'image', mimeType: 'image/png', sizeBytes: 1024, contentHash: 'sha256:lookbook-sheet', width: 1024, height: 768, durationSeconds: null,
    },
  };
}

function makeVisualLanguageCommandReport(type: string) {
  return {
    valid: true as const,
    warnings: [],
    project: { projectName: 'test-project' },
    changes: [{ type }],
    resourceKeys: [],
  };
}

function generationPreviewResource(): MediaGenerationPreviewResource {
  return {
    kind: 'mediaGenerationPreview',
    documentPath: 'tmp/operations/media-generation/request.json' as ProjectRelativePath,
    provider: 'acme',
    model: 'image-basic',
    mediaKind: 'image',
    prompt: 'Create a lean character sheet.',
    references: [],
    configuration: {},
    editable: true,
    diagnostics: [],
    requestSha256: 'a'.repeat(64),
    estimate: null,
  };
}
function makeRecoverableMutationReport(input: {
  changeType: string;
  itemId: string;
  resourceKeys: string[];
}) {
  return {
    valid: true as const,
    warnings: [],
    project: {
      id: 'project_test0001',
      projectName: 'constantinople',
    },
    changes: [{ type: input.changeType, itemId: input.itemId }],
    recovery: {
      operationId: 'trash_operation_test0001',
      trashItemIds: ['trash_item_test0001'],
      restorable: true,
      restoreCommand: {
        name: 'trash.restore' as const,
        trashItemId: 'trash_item_test0001',
      },
    },
    resourceKeys: input.resourceKeys,
  };
}

function makeLookbookWriteReport(input: { lookbook: Lookbook }) {
  return {
    ...makeVisualLanguageCommandReport('lookbook.updated'),
    lookbook: input.lookbook,
    sourceInspirationFolders: [],
  };
}

function makeLookbookImageMutationReport(
  lookbookId: string,
  image?: ReturnType<typeof makeLookbookImage>
) {
  return {
    ...makeVisualLanguageCommandReport('lookbook.imageChanged'),
    lookbookId,
    ...(image ? { image } : {}),
  };
}

function makeLookbookSheetMutationReport(
  lookbookId: string,
  sheet?: ReturnType<typeof makeLookbookSheet>
) {
  return {
    ...makeVisualLanguageCommandReport('lookbook.sheetChanged'),
    lookbookId,
    ...(sheet ? { sheet } : {}),
  };
}
