import { assetFileSelectionTargetKey } from '../asset-files/selection-targets.js';
import { listCastCostumeRecords } from '../database/access/casting/costumes.js';
import { listCastLookRecords } from '../database/access/casting/looks.js';
import { readSelectedAssetFileRecord } from '../database/access/selected-asset-files.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';

/** The director's casting choices for one Cast Member, in Look and costume order. */
export interface CastMemberCastingChoices {
  castPictureAssetFileIds: string[];
  pickedSheetAssetFileIds: string[];
}

export function readCastMemberCastingChoices(session: DatabaseSession, castMemberId: string): CastMemberCastingChoices {
  const selected = (target: { kind: 'castLook' | 'castCostume'; id: string }) =>
    readSelectedAssetFileRecord(session, assetFileSelectionTargetKey(target))?.assetFileId ?? null;
  return {
    castPictureAssetFileIds: listCastLookRecords(session, castMemberId)
      .flatMap((look) => selected({ kind: 'castLook', id: look.id }) ?? []),
    pickedSheetAssetFileIds: listCastCostumeRecords(session, castMemberId)
      .flatMap((costume) => selected({ kind: 'castCostume', id: costume.id }) ?? []),
  };
}
