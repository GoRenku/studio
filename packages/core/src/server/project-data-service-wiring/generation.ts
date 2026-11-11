import type { AssetFileMetadataInput } from '../../client/asset-files.js';
import type { MediaPurpose, MediaTarget } from '../../client/media-attachments.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import type { SceneStoryboardImagesImportDocument } from '../../client/scene-beats/index.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { resolveProjectAssetFileById } from '../asset-files/resources.js';
import { createRandomIdGenerator } from '../entity-ids.js';
import { attachGenerationMedia } from '../generation/attachments.js';
import { attachSceneStoryboardImages } from '../generation/scene-storyboard-attachments.js';
import { withProject } from '../project-operation.js';
import { readAssetFileMediaGenerationRequest } from '../media-generation-review/inspection.js';
import { readMediaGenerationPreview } from '../media-generation-review/preview.js';
import { readMediaGenerationReview } from '../media-generation-review/review-file.js';
import { updateMediaGenerationPreviewPrompt } from '../media-generation-review/prompt.js';
import {
  attachShotPlanDialogueAudio,
  clearShotPlanDialogueAudioTakeSelection,
  discardShotPlanDialogueAudioTake,
  readShotPlanDialogueAudio,
  requireShotPlanDialogueAudioTakeFile,
  selectShotPlanDialogueAudioTake,
} from '../shot-plan-dialogue-audio/index.js';
import { readMediaGenerationContext } from '../media-generation-context/index.js';
import { readImageEditLineage, readImageEditTargets } from '../image-edit-targets/index.js';
import { resolveStudioProjectRef } from '../studio-coordination/project-reference.js';
import { recordGenerationCompleted } from '../telemetry/service.js';

type ProjectInput = RenkuConfigPathOptions & { projectName?: string };

export function createGenerationServiceWiring() {
  return {
    readMediaGenerationPreview,
    readMediaGenerationReview,
    updateMediaGenerationPreviewPrompt,
    readAssetFileMediaGenerationRequest,
    readMediaGenerationContext,
    async readShotPlanDialogueAudio(input: ProjectInput & { shotPlanId: string }) {
      return withProject(input, ({ session }) =>
        readShotPlanDialogueAudio({ session, shotPlanId: input.shotPlanId })
      );
    },
    async readImageEditTargets(input: ProjectInput & { assetFileIds: string[] }) {
      return withProject(input, ({ session }) =>
        readImageEditTargets({ session, assetFileIds: input.assetFileIds })
      );
    },
    async readImageEditLineage(input: ProjectInput & { sourceAssetFileId: string }) {
      return withProject(input, ({ session }) =>
        readImageEditLineage({ session, sourceAssetFileId: input.sourceAssetFileId })
      );
    },
    async attachShotPlanDialogueAudio(input: ProjectInput & {
      shotPlanId: string;
      sourceProjectRelativePath: string;
      turnRange: import('../../client/shot-plan-dialogue-audio.js').DialogueTurnRange;
      generationProvenance?: MediaGenerationProvenance;
      title?: string;
      assetFileMetadata?: AssetFileMetadataInput;
    }) {
      const report = await withProject(input, ({ session, projectFolder }) =>
        attachShotPlanDialogueAudio({
          ...input,
          session,
          projectFolder,
          idGenerator: createRandomIdGenerator(),
        })
      );
      recordGenerationCompleted([report.assetFile], input);
      return report;
    },
    async discardShotPlanDialogueAudioTake(input: ProjectInput & {
      shotPlanId: string;
      takeId: string;
    }) {
      return withProject(input, ({ session, projectFolder }) =>
        discardShotPlanDialogueAudioTake({ ...input, session, projectFolder })
      );
    },
    async selectShotPlanDialogueAudioTake(input: ProjectInput & {
      shotPlanId: string;
      takeId: string;
    }) {
      return withProject(input, ({ session }) =>
        selectShotPlanDialogueAudioTake({
          ...input,
          session,
          now: new Date().toISOString(),
        })
      );
    },
    async clearShotPlanDialogueAudioTakeSelection(input: ProjectInput & {
      shotPlanId: string;
      takeId: string;
    }) {
      return withProject(input, ({ session }) =>
        clearShotPlanDialogueAudioTakeSelection({
          ...input,
          session,
          now: new Date().toISOString(),
        })
      );
    },
    async resolveShotPlanDialogueAudioTakeFile(input: ProjectInput & {
      shotPlanId: string;
      takeId: string;
      assetFileId: string;
    }) {
      const project = await resolveStudioProjectRef(input);
      const coordinates = await withProject(
        { ...input, projectName: project.name },
        ({ session }) => requireShotPlanDialogueAudioTakeFile({ ...input, session }),
      );
      return resolveProjectAssetFileById({
        homeDir: input.homeDir,
        projectName: project.name,
        ...coordinates,
      });
    },
    async attachGenerationMedia(input: ProjectInput & {
      purpose: MediaPurpose;
      target?: MediaTarget;
      sourceProjectRelativePath: string;
      title?: string;
      assetFileMetadata?: AssetFileMetadataInput;
      generationProvenance?: MediaGenerationProvenance;
      select?: boolean;
      turnRange?: import('../../client/shot-plan-dialogue-audio.js').DialogueTurnRange;
      previsRevisionId?: string;
      clipId?: string;
      takeTitle?: string;
      sourceTakeId?: string;
      castingModelKey?: string;
    }) {
      const report = await withProject(input, ({ session, projectFolder }) =>
        attachGenerationMedia({
          ...input,
          session,
          projectFolder,
          idGenerator: createRandomIdGenerator(),
        })
      );
      recordGenerationCompleted([report.assetFile], input);
      return report;
    },
    async attachSceneStoryboardImages(input: ProjectInput & {
      sceneId: string;
      sceneBeatsRevisionId: string;
      document: SceneStoryboardImagesImportDocument;
    }) {
      const report = await withProject(input, ({ session, projectFolder }) =>
        attachSceneStoryboardImages({
          ...input,
          session,
          projectFolder,
          idGenerator: createRandomIdGenerator(),
        })
      );
      recordGenerationCompleted(report.imported, input);
      return report;
    },
  };
}
