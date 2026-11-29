import type { DirectorCastReadiness } from '../../client/index.js';
import { readCastMemberCastingReadiness } from '../casting/readiness.js';
import { readActiveCastDesignId } from '../database/access/cast-designs.js';
import { listCastMemberRecords } from '../database/access/cast-members.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';

export function readCastReadiness(session: DatabaseSession): DirectorCastReadiness {
  const visualCastMembers = listCastMemberRecords(session).filter(
    (castMember) => !castMember.isVoiceOver
  );
  const missingActiveCastDesignCastMemberIds = visualCastMembers
    .filter((castMember) => !readActiveCastDesignId(session, castMember.id))
    .map((castMember) => castMember.id);
  const castMembersMissingCasting = visualCastMembers
    .map((castMember) => readCastMemberCastingReadiness(session, castMember.id))
    .filter((readiness) => !readiness.isCast);

  return {
    castMemberCount: visualCastMembers.length,
    activeCastDesignCount: visualCastMembers.length - missingActiveCastDesignCastMemberIds.length,
    missingActiveCastDesignCastMemberIds,
    castMembersMissingCasting,
    everyCastMemberIsCast:
      visualCastMembers.length > 0 &&
      castMembersMissingCasting.length === 0,
  };
}
