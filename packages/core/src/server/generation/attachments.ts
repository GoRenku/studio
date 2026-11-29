import type { ShotPlanClipTake } from '../../client/shot-plan-clips.js';
import type {
  AssetFile,
  AssetFileMetadataInput,
} from '../../client/asset-files.js';
import type { MediaPurpose, MediaTarget } from '../../client/media-attachments.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import type { DialogueTurnRange } from '../../client/shot-plan-dialogue-audio.js';
import { normalizeAssetFileMetadata } from '../asset-files/metadata.js';
import { validateMediaGenerationProvenance } from '../asset-files/generation-provenance.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { assetFileSelectionTargetForOwnerType } from '../asset-files/selection.js';
import { readProjectRecord } from '../database/access/project.js';
import type { CastingRound } from '../../client/casting/model.js';
import { castingRoundSelectionTarget } from '../casting/rounds/round-images.js';
import { readCastingRoundRecord } from '../database/access/casting/rounds.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import type { ProjectIdGenerator } from '../entity-ids.js';
import { requireLookbookRecordById } from '../database/access/lookbook.js';
import { ProjectDataError } from '../project-data-error.js';
import {
  generatedMediaAttachmentResourceKeys,
  resolveGeneratedMediaAttachment,
} from './attachment-destinations.js';
import { attachmentOrigin } from './attachment-origin.js';
import { persistGeneratedMediaAttachment } from './attachment-persistence.js';
import { attachShotPlanDialogueAudio } from '../shot-plan-dialogue-audio/attachment.js';
import { attachImageEditMedia } from '../image-edit-attachments/index.js';
import { attachVideoEditMedia } from '../video-edit-attachments/index.js';
import { resolveClipAttachmentRevision, resolveClipAttachmentTarget } from '../shot-plan-clips/attachment.js';
import { validatePrevisGenerationSource } from '../shot-plan-previs/generation-source.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

export interface AttachGenerationMediaInput {
  purpose: MediaPurpose;
  target?: MediaTarget;
  sourceProjectRelativePath: string;
  title?: string;
  assetFileMetadata?: AssetFileMetadataInput;
  generationProvenance?: MediaGenerationProvenance;
  select?: boolean;
  turnRange?: DialogueTurnRange;
  previsRevisionId?: string;
  clipId?: string;
  takeTitle?: string;
  sourceTakeId?: string;
  /**
   * For a casting candidate or character sheet: the Skill model key of the round route that
   * generated it. Required with a generation record; omitted for an outside image.
   */
  castingModelKey?: string;
}

export interface GenerationMediaAttachmentReport {
  take?: ShotPlanClipTake;
  valid: true;
  purpose: MediaPurpose;
  target: MediaTarget;
  assetFile: AssetFile;
  generationProvenance: MediaGenerationProvenance | null;
  resourceKeys: string[];
  project: { projectName: string; id: string; projectFolder: string };
  ownerRecord?: { kind: 'lookbookImage' | 'lookbookSheet'; id: string };
}

export function attachGenerationMedia(request: AttachGenerationMediaInput & {
  session: DatabaseSession;
  projectFolder: string;
  files: ProjectFileStore;
  idGenerator: ProjectIdGenerator;
  providerCatalog: ProviderCatalog;
}): GenerationMediaAttachmentReport {
  const input = { ...request, target: resolveClipAttachmentTarget(request.session, request) };
  const clipRevisionId = resolveClipAttachmentRevision(input.session, input);
  const previsRevisionId = validatePrevisGenerationSource(input.session, { ...input, previsRevisionId: clipRevisionId ?? input.previsRevisionId });
  const generationProvenance = input.generationProvenance === undefined
    ? null
    : validateMediaGenerationProvenance(input.generationProvenance, input.providerCatalog);
  if (input.purpose === 'image.edit') {
    if (input.target.kind !== 'assetFile') {
      throw new ProjectDataError(
        'CORE_GENERATION_ATTACHMENT_TARGET_INVALID',
        'image.edit attachment requires an Asset target: the image being edited.',
      );
    }
    return attachImageEditMedia({
      ...input,
      purpose: 'image.edit',
      target: input.target,
      generationProvenance,
    });
  }
  if (input.purpose === 'video.edit') {
    if (input.target.kind !== 'assetFile') {
      throw new ProjectDataError(
        'CORE_GENERATION_ATTACHMENT_TARGET_INVALID',
        'video.edit attachment requires an Asset target: the video being edited.',
      );
    }
    return attachVideoEditMedia({
      ...input,
      purpose: 'video.edit',
      target: input.target,
      generationProvenance,
    });
  }
  if (input.purpose === 'shot-plan.dialogue-audio') {
    if (input.target.kind !== 'shotPlan' || !input.turnRange) {
      throw new ProjectDataError(
        'CORE_GENERATION_ATTACHMENT_TARGET_INVALID',
        'Shot Plan Dialogue Audio attachment requires a Shot Plan target and a turn range.',
      );
    }
    const attached = attachShotPlanDialogueAudio({
      ...input,
      shotPlanId: input.target.id,
      turnRange: input.turnRange,
      generationProvenance,
    });
    const project = readProjectRecord(input.session);
    if (!project) {
      throw new ProjectDataError(
        'CORE_GENERATION_ATTACHMENT_FAILED',
        'Shot Plan Dialogue Audio project was not found.',
      );
    }
    return {
      valid: true,
      purpose: input.purpose,
      target: input.target,
      assetFile: attached.assetFile,
      generationProvenance,
      resourceKeys: attached.resourceKeys,
      project: {
        projectName: project.projectName,
        id: project.id,
        projectFolder: input.projectFolder,
      },
    };
  }
  const attachment = resolveGeneratedMediaAttachment({
    purpose: input.purpose,
    target: input.target,
    session: input.session,
    ...(input.title ? { title: input.title } : {}),
  });
  if (generationProvenance && generationProvenance.mediaKind !== attachment.mediaKind) {
    throw new ProjectDataError(
      'CORE_MEDIA_GENERATION_PROVENANCE_INVALID',
      `Provenance media kind ${generationProvenance.mediaKind} does not match ${attachment.mediaKind} attachment.`,
    );
  }
  validateLookbookKind(input);
  const castingRound = attachment.castingRoundId
    ? readCastingRoundRecord(input.session, attachment.castingRoundId)
    : null;
  const selectionTarget = !input.select
    ? null
    : castingRound
      ? castingRoundSelectionTarget(castingRound)
      : assetFileSelectionTargetForOwnerType(attachment.destination.owner, attachment.assetFileType);
  const authoredFromShotPlanId = input.target.kind === 'shotPlan'
    ? input.target.id
    : null;
  const persisted = persistGeneratedMediaAttachment({
    previsRevisionId,
    clipTake: input.clipId ? { clipId: input.clipId, title: input.takeTitle, sourceTakeId: input.sourceTakeId } : undefined,
    session: input.session,
    files: input.files,
    idGenerator: input.idGenerator,
    now: new Date().toISOString(),
    sourceProjectRelativePath: input.sourceProjectRelativePath,
    destination: attachment.destination,
    assetFileMetadata: {
      type: attachment.assetFileType,
      mediaKind: attachment.mediaKind,
      title: input.title?.trim() || attachment.label,
      ...normalizeAssetFileMetadata(input.assetFileMetadata ?? {}),
      origin: attachmentOrigin(generationProvenance),
    },
    ...(selectionTarget ? { selectionTarget } : {}),
    ...(generationProvenance ? { generationProvenance } : {}),
    ...(authoredFromShotPlanId ? { authoredFromShotPlanId } : {}),
    ...(castingRound
      ? { castingCandidate: castingCandidate(castingRound, input.castingModelKey, generationProvenance !== null) }
      : {}),
  });
  const project = readProjectRecord(input.session);
  const assetFile = readOwnedAssetFile(input.session, {
    owner: attachment.destination.owner,
    assetFileId: persisted.assetFileId,
  });
  if (!project || !assetFile) {
    throw new ProjectDataError(
      'CORE_GENERATION_ATTACHMENT_FAILED',
      'Media attachment was not persisted.',
    );
  }
  return {
    valid: true,
    purpose: input.purpose,
    target: input.target,
    assetFile,
    generationProvenance,
    resourceKeys: generatedMediaAttachmentResourceKeys({
      attachment,
      authoredFromShotPlanId,
      session: input.session,
      selectionTarget,
    }),
    project: {
      projectName: project.projectName,
      id: project.id,
      projectFolder: input.projectFolder,
    },
    ...(persisted.take ? { take: persisted.take } : {}),
    ...(persisted.ownerRecord ? { ownerRecord: persisted.ownerRecord } : {}),
  };
}

/**
 * A generated round image names which of its round's routes made it; an outside image without a
 * generation record may name none and shows as added.
 */
function castingCandidate(
  round: CastingRound,
  modelKey: string | undefined,
  hasGenerationRecord: boolean
): { roundId: string; modelKey: string | null } {
  if (modelKey === undefined && !hasGenerationRecord) {
    return { roundId: round.id, modelKey: null };
  }
  if (!modelKey || !round.routes.some((route) => route.model.key === modelKey)) {
    throw new ProjectDataError(
      'CASTING_CANDIDATE_MODEL_INVALID',
      'A generated casting image must name the model key of one of its round\'s routes.',
      { suggestion: `Pass --casting-model with one of: ${round.routes.map((route) => route.model.key).join(', ') || 'the round routes'}.` },
    );
  }
  return { roundId: round.id, modelKey };
}

function validateLookbookKind(
  input: AttachGenerationMediaInput & { session: DatabaseSession; target: MediaTarget },
): void {
  if (input.target.kind !== 'lookbook') {
    return;
  }
  const lookbook = requireLookbookRecordById(input.session, input.target.id);
  const requiredKind = input.purpose === 'lookbook.video-sheet'
    ? 'production'
    : input.purpose === 'lookbook.storyboard-sheet'
      ? 'storyboard'
      : null;
  if (requiredKind && lookbook.kind !== requiredKind) {
    throw new ProjectDataError(
      'CORE_LOOKBOOK_TARGET_KIND_INVALID',
      `${input.purpose} requires the current ${requiredKind} Lookbook.`,
    );
  }
}
