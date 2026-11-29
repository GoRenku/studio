import { createShotPlanClipsRoute } from './shot-plan-clips.js';
import { createProjectTemporaryFilesRoute } from './project-temporary-files.js';
import {
  createProjectDataService,
  type ProjectDataService,
} from '@gorenku/studio-core/server';
import { Hono, type MiddlewareHandler } from 'hono';
import { projectErrorResponse } from '../errors.js';
import {
  toProjectLibraryResponse,
  toProjectShellResponse,
} from '../http/project-responses.js';
import { createStudioApiTokenMiddleware } from '../http/studio-api-token.js';
import { readProjectCreateRequest } from '../http/project-create-request.js';
import { readProjectDeleteRequest } from '../http/project-delete-request.js';
import type { StudioRuntimeToken } from '../studio-runtime-token.js';
import { createAssetFilesRoute } from './asset-files.js';
import { createSupportingFilesRoute } from './supporting-files.js';
import { createContinuityRoute } from './continuity.js';
import { createGenerationPreviewRoute } from './generation-preview.js';
import { createGenerationRequestsRoute } from './generation-requests.js';
import { createMovieStudioSelectionContextRoute } from './movie-studio-selection-context.js';
import { createNavigationRoute } from './navigation.js';
import { createProjectInformationRoute } from './project-information.js';
import { createProductionPathRoute } from './production-path.js';
import { createProjectSettingsRoute } from './project-settings.js';
import { createScreenplayRoute } from './screenplay/index.js';
import { createShotPlansRoute } from './shot-plans.js';
import { createShotPlanStagingRoute } from './shot-plan-staging.js';
import { createStagingSharedDocumentsRoute } from './staging-shared-documents.js';
import { createTrashRoute } from './trash.js';
import { createVisualLanguageRoute } from './visual-language.js';
import { createShotPlanVideoGenerationsRoute } from './shot-plan-video-generations.js';
import { createSceneStoryboardImagesRoute } from './scene-storyboard-images.js';
import { createShotPlanDialogueAudioRoute } from './shot-plan-dialogue-audio.js';
import { createCastVoicesRoute } from './cast-voices.js';
import { createCastCastingRoute } from './cast-casting.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';
import type { StudioEdition } from '../studio-edition.js';

export interface CreateProjectsRouteOptions {
  projectData?: ProjectsRouteProjectData;
  token?: StudioRuntimeToken;
  /** The cloud edition leaves out the Project routes that open a folder on the person's computer. */
  edition: StudioEdition;
  /** The runtime's providers, for the checks Core runs on generation requests. */
  providerCatalog: ProviderCatalog;
}

export type ProjectsRouteProjectData = Pick<
  ProjectDataService,
  | 'cleanProjectTemporaryFiles'
  | 'createMovieProject'
  | 'deleteProject'
  | 'listLibrary'
  | 'readProject'
  | 'readProjectShell'
  | 'openProjectInStudio'
  | 'readProjectInformationResource'
  | 'readProjectSettings'
  | 'replaceProjectSettings'
  | 'listCastNavigation'
  | 'listLocationNavigation'
  | 'listAssetFilePage'
  | 'listProjectSupportingFiles'
  | 'uploadScreenplaySupportingMaterial'
  | 'readProjectSupportingFileInformation'
  | 'resolveProjectSupportingFile'
  | 'discardProjectSupportingFile'
  | 'readSceneDesignResource'
  | 'readCastOverviewResource'
  | 'readCastMemberResource'
  | 'readCastMemberCharacterArcResource'
  | 'readCastCastingResource'
  | 'setCastingCandidateStatus'
  | 'updateCastMemberVoiceOverStatus'
  | 'readLocationOverviewResource'
  | 'readLocationResource'
  | 'readPropOverviewResource'
  | 'readPropResource'
  | 'readStoryArcResource'
  | 'readProductionPathResource'
  | 'readFdxUpdateStatus' | 'prepareFdxExportFolder' | 'reviewFdxUpdate' | 'applyFdxUpdate'
  | 'readFdxExportFile' | 'replaceFdxExportFile'
  | 'readScreenplayStructure'
  | 'readScreenplaySection'
  | 'readScreenplayScene'
  | 'readShotPlanDialogueAudio'
  | 'discardShotPlanDialogueAudioTake'
  | 'selectShotPlanDialogueAudioTake'
  | 'clearShotPlanDialogueAudioTakeSelection'
  | 'resolveShotPlanDialogueAudioTakeFile'
  | 'readSceneBeatsResource'
  | 'readScreenplayBeatGalleryResource'
  | 'readStudioSelectionContext'
  | 'listSceneShotPlans'
  | 'readShotPlan'
  | 'readShotPlanPrevis'
  | 'readShotPlanStaging'
  | 'writeShotPlanStaging'
  | 'recordShotPlanStaging'
  | 'writeLocationSetLayout'
  | 'writeCastStandIn'
  | 'writePropStandIn'
  | 'readShotPlanClips'
  | 'createShotPlanClip'
  | 'selectShotPlanClipTake'
  | 'updateShotPlanClipTake'
  | 'readShotPlanAssetFiles'
  | 'discardShotPlanAssetFile'
  | 'readSceneStoryboardStatus'
  | 'selectSceneStoryboardImageCandidate'
  | 'discardSceneStoryboardImageCandidate'
  | 'deleteShotPlan'
  | 'patchProjectInformation'
  | 'listAssetFiles'
  | 'resolveProjectAssetFileById'
  | 'selectAssetFile'
  | 'clearAssetFileSelection'
  | 'discardAssetFile'
  | 'listTrash'
  | 'restoreTrashItem'
  | 'previewGarbageCollection'
  | 'emptyTrash'
  | 'listSceneShotPlanVideoGenerations'
  | 'listCastVoices'
  | 'readCastVoice'
  | 'removeCastVoice'
  | 'selectDefaultCastVoice'
  | 'readInspirationResource'
  | 'readInspirationFolder'
  | 'createInspirationFolder'
  | 'renameInspirationFolder'
  | 'reorderInspirationFolders'
  | 'deleteInspirationFolder'
  | 'writeInspirationImage'
  | 'deleteInspirationImage'
  | 'readInspirationAnalysis'
  | 'validateInspirationAnalysis'
  | 'writeInspirationAnalysis'
  | 'readProjectLookbooks'
  | 'readProductionLookbook'
  | 'readStoryboardLookbook'
  | 'validateProductionLookbook'
  | 'validateStoryboardLookbook'
  | 'writeProductionLookbook'
  | 'writeStoryboardLookbook'
  | 'setLookbookSourceInspirations'
  | 'listLookbookSourceInspirations'
  | 'attachGenerationMedia'
  | 'deleteLookbookImage'
  | 'deleteLookbookSheet'
  | 'setLookbookImagePlacement'
  | 'readMediaGenerationPreview'
  | 'updateMediaGenerationPreviewPrompt'
  | 'readAssetFileMediaGenerationRequest'
>;

export function createProjectsRoute(
  options: CreateProjectsRouteOptions
) {
  const projectData =
    options.projectData ??
    (createProjectDataService() as unknown as ProjectsRouteProjectData);
  const requireToken: MiddlewareHandler = options.token
    ? createStudioApiTokenMiddleware(options.token)
    : async (_c, next) => {
        await next();
      };

  return new Hono()
    .get('/', async (c) => {
      try {
        const library = await projectData.listLibrary();
        return c.json({ library: toProjectLibraryResponse(library) });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/', requireToken, async (c) => {
      try {
        const request = readProjectCreateRequest(
          await c.req.json().catch(() => undefined)
        );
        const report = await projectData.createMovieProject(request);
        return c.json({ report }, 201);
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .delete('/:projectName', requireToken, async (c) => {
      try {
        const request = readProjectDeleteRequest(
          await c.req.json().catch(() => undefined)
        );
        const report = await projectData.deleteProject({
          projectName: c.req.param('projectName'),
          confirmationProjectName: request.confirmationProjectName,
        });
        return c.json({ report });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .get('/:projectName', async (c) => {
      try {
        const projectName = c.req.param('projectName') as string;
        const [project, library] = await Promise.all([
          projectData.openProjectInStudio({ projectName }),
          projectData.listLibrary(),
        ]);
        return c.json({
          project: toProjectShellResponse(project, library.storageRoot),
        });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .route('/:projectName', createNavigationRoute({ projectData }))
    .route('/:projectName', createContinuityRoute({ projectData, requireToken }))
    .route('/:projectName', createScreenplayRoute({ projectData, requireToken, edition: options.edition }))
    .route('/:projectName', createShotPlanDialogueAudioRoute({ projectData, requireToken }))
    .route('/:projectName', createShotPlanClipsRoute({ projectData, requireToken }))
    .route('/:projectName', createShotPlansRoute({ projectData, requireToken }))
    .route('/:projectName', createShotPlanStagingRoute({ projectData, requireToken }))
    .route('/:projectName', createStagingSharedDocumentsRoute({ projectData, requireToken }))
    .route('/:projectName', createSceneStoryboardImagesRoute({ projectData, requireToken }))
    .route(
      '/:projectName',
      createShotPlanVideoGenerationsRoute({ projectData, requireToken }),
    )
    .route('/:projectName', createVisualLanguageRoute({ projectData, providerCatalog: options.providerCatalog }))
    .route('/:projectName', createAssetFilesRoute({ projectData, requireToken }))
    .route('/:projectName', createSupportingFilesRoute({ projectData, requireToken, edition: options.edition }))
    .route('/:projectName', createCastVoicesRoute({ projectData, requireToken }))
    .route('/:projectName', createCastCastingRoute({ projectData, requireToken }))
    .route(
      '/:projectName',
      createGenerationPreviewRoute({ projectData, requireToken, providerCatalog: options.providerCatalog })
    )
    .route('/:projectName', createGenerationRequestsRoute({ projectData, requireToken }))
    .route('/:projectName', createTrashRoute({ projectData, requireToken }))
    .route(
      '/:projectName',
      createProjectInformationRoute({ projectData, requireToken })
    )
    .route('/:projectName', createProductionPathRoute({ projectData }))
    .route(
      '/:projectName',
      createProjectSettingsRoute({ projectData, requireToken })
    )
    .route(
      '/:projectName',
      createProjectTemporaryFilesRoute({ projectData, requireToken })
    )
    .route(
      '/:projectName',
      createMovieStudioSelectionContextRoute({ projectData })
    );
}
