import type { AssetFile } from '../../client/asset-files.js';
import type { ProjectAssetFileDestination } from '../project-asset-files/index.js';
import { castingImageEditSourceRoundless } from '../casting/rounds/round-images.js';
import { readCastingCandidateRecord } from '../database/access/casting/rounds.js';
import { ProjectDataError } from '../project-data-error.js';
import { studioAssetFileOwnerSurfaceResourceKeys } from '../studio-coordination/resource-keys.js';
import type { ImageEditContinuation, ImageEditContinuationInput } from './continuation-registry.js';

type CastingImageDestination = (castMemberId: string, source: AssetFile) => ProjectAssetFileDestination;

const CASTING_IMAGE_DESTINATIONS: Record<string, CastingImageDestination> = {
  casting_candidate: (castMemberId) => ({ kind: 'cast.castingCandidate', castMemberId }),
  character_sheet: (castMemberId, source) => ({
    kind: 'cast.characterSheet',
    castMemberId,
    semanticName: source.referenceName?.trim() || source.title || source.id,
  }),
};

/** An edited casting candidate or character sheet joins its source's round, unselected. */
export function resolveCastingImageEditContinuation(
  input: ImageEditContinuationInput,
): ImageEditContinuation | null {
  const { source } = input;
  const destination = CASTING_IMAGE_DESTINATIONS[source.type];
  if (!destination) {
    return null;
  }
  if (source.owner.kind !== 'castMember') {
    throw new ProjectDataError(
      'CORE_IMAGE_EDIT_OWNER_INVALID',
      `Asset ${source.id} has ownership that is invalid for ${source.type}.`,
    );
  }
  const candidate = readCastingCandidateRecord(input.session, source.id);
  if (!candidate) {
    throw castingImageEditSourceRoundless(source);
  }
  return {
    owner: source.owner,
    assetFileType: source.type,
    destination: destination(source.owner.id, source),
    resourceKeys: studioAssetFileOwnerSurfaceResourceKeys(source.owner),
    castingRoundId: candidate.roundId,
  };
}
