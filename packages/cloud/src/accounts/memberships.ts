import { StructuredError } from '@gorenku/studio-diagnostics';
import { fetchActiveMembership } from './workos-api.js';

/** The invite list is WorkOS: a person may use Renku Cloud while they are an active member of its organization. */
export async function assertMember(env: Env, workosUserId: string): Promise<void> {
  if (!(await fetchActiveMembership(env, workosUserId))) {
    throw new StructuredError({
      code: 'FRONT_DOOR_NOT_INVITED',
      message: 'This account is not a member of Renku Cloud yet.',
      suggestion: 'Ask the Renku team for an invite, then sign in again.',
    });
  }
}

/** The HTTP status for each refusal of the membership check. */
export const MEMBERSHIP_REFUSAL_STATUS: Readonly<Record<string, number>> = {
  FRONT_DOOR_NOT_INVITED: 403,
  FRONT_DOOR_MEMBERSHIP_CHECK_FAILED: 503,
};
