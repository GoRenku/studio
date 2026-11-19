import type { CastMember } from '../../client/cast-members.js';
import type { CastMemberCastingReadiness } from '../../client/casting/model.js';
import type { CastDesignContextReport } from '../../client/department-design.js';
import { assetFileSelectionTargetKey } from '../asset-files/selection-targets.js';
import { readCastMemberCastingChoices } from './choices.js';
import { listCastCostumeRecords } from '../database/access/casting/costumes.js';
import { listCastLookRecords } from '../database/access/casting/looks.js';
import { readSelectedAssetFileRecord } from '../database/access/selected-asset-files.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';

/** Which Looks still need casting and which costumes still need a picked character sheet. */
export function readCastMemberCastingReadiness(
  session: DatabaseSession,
  castMemberId: string
): CastMemberCastingReadiness {
  const looks = listCastLookRecords(session, castMemberId);
  const costumes = listCastCostumeRecords(session, castMemberId);
  const isSelected = (target: { kind: 'castLook' | 'castCostume'; id: string }) =>
    readSelectedAssetFileRecord(session, assetFileSelectionTargetKey(target)) !== null;
  const uncastLookIds = looks.filter((look) => !isSelected({ kind: 'castLook', id: look.id })).map((look) => look.id);
  const lookIdsWithoutCostume = looks
    .filter((look) => !costumes.some((costume) => costume.lookId === look.id))
    .map((look) => look.id);
  const unpickedCostumeIds = costumes
    .filter((costume) => !isSelected({ kind: 'castCostume', id: costume.id }))
    .map((costume) => costume.id);
  return {
    castMemberId,
    hasLook: looks.length > 0,
    uncastLookIds,
    lookIdsWithoutCostume,
    unpickedCostumeIds,
    isCast: looks.length > 0
      && uncastLookIds.length === 0
      && lookIdsWithoutCostume.length === 0
      && unpickedCostumeIds.length === 0,
  };
}

/** What the Cast Design context tells the agent about making this Cast Member's media. */
export function readCastDesignGenerationReadiness(
  session: DatabaseSession,
  castMember: CastMember
): CastDesignContextReport['generationReadiness'] {
  if (castMember.isVoiceOver) {
    return {
      casting: null,
      profile: true,
      notes: [
        'Voice-over Cast Members are not cast and have no character sheets.',
        'Use cast.profile for a symbolic navigation image only; it must not be treated as a physical character reference.',
        'Use Cast Voice records for durable voice identity and samples.',
      ],
    };
  }
  const casting = readCastMemberCastingReadiness(session, castMember.id);
  return {
    casting,
    profile: readCastMemberCastingChoices(session, castMember.id).castPictureAssetFileIds.length > 0,
    notes: [
      'Each Look is cast in a casting round and each costume picks one character sheet from its sheet rounds; see casting-director.',
      'Make cast.profile from the first cast Look\'s cast picture.',
    ],
  };
}
