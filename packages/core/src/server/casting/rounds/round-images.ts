import type { AssetFile } from '../../../client/asset-files.js';
import type { CastingRound, CastingRoundSubject } from '../../../client/casting/model.js';
import { ProjectDataError } from '../../project-data-error.js';

/** Casting candidates and character sheets exist only inside a Casting Round. */
const CASTING_IMAGE_TYPES: ReadonlySet<string> = new Set(['casting_candidate', 'character_sheet']);

export function isCastingImageType(assetFileType: string): boolean {
  return CASTING_IMAGE_TYPES.has(assetFileType);
}

/** Refuses to save a casting candidate or character sheet that names no round. */
export function assertCastingImageHasRound(input: { assetFileType: string; castingRoundId: string | undefined }): void {
  if (isCastingImageType(input.assetFileType) && !input.castingRoundId) {
    throw new ProjectDataError(
      'CASTING_IMAGE_ROUND_REQUIRED',
      `A ${input.assetFileType} is always saved into a casting round.`,
      { suggestion: 'Import it with --target casting-round:<round-id> for the Look or costume it belongs to.' },
    );
  }
}

/** An edit of a casting image whose source is no longer in any round has nowhere to go. */
export function castingImageEditSourceRoundless(source: AssetFile): ProjectDataError {
  return new ProjectDataError(
    'CASTING_IMAGE_ROUND_REQUIRED',
    `${source.title ?? source.id} is not in a casting round, so its edit has no round to join.`,
    { suggestion: 'Run a new round for the Look or costume and use this image as a reference.' },
  );
}

/** What importing a round image with --select chooses: the Look's cast candidate or the costume's sheet. */
export function castingRoundSelectionTarget(round: CastingRound): CastingRoundSubject {
  return round.subject;
}
