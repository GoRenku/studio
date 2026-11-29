import type { ImageDetailLevel } from '../default-models.js';
import type { CastingRoute, CastingRoundSubject, CastingSettings, CastLook } from './model.js';

/**
 * Which saved casting defaults a round reads: a Look's casting candidate
 * rounds, or a costume's character sheet rounds.
 */
export const CASTING_ROUND_SUBJECT_DEFAULTS: Record<CastingRoundSubject['kind'], {
  routes: (settings: CastingSettings) => CastingRoute[];
  detail: (settings: CastingSettings) => ImageDetailLevel;
}> = {
  castLook: {
    routes: (settings) => settings.candidateRoutes,
    detail: (settings) => settings.candidateDetail,
  },
  castCostume: {
    routes: (settings) => settings.characterSheetRoutes,
    detail: (settings) => settings.characterSheetDetail,
  },
};

/**
 * The identity references a round starts from when the director names none:
 * a costume's character sheets keep the face of its Look's cast candidate; a
 * Look's casting candidates start from no reference.
 */
export function castingRoundIdentityReferences(
  kind: CastingRoundSubject['kind'],
  look: Pick<CastLook, 'castCandidateAssetFileId'>,
): string[] {
  return kind === 'castCostume' && look.castCandidateAssetFileId ? [look.castCandidateAssetFileId] : [];
}
