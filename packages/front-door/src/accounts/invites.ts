import { StructuredError } from '@gorenku/studio-diagnostics';

/** The invite list is the operator secret INVITED_EMAILS: comma-separated email addresses. */
export function assertInvited(env: Env, email: string): void {
  if (env.INVITED_EMAILS === undefined) {
    throw new StructuredError({
      code: 'FRONT_DOOR_INVITES_MISSING',
      message: 'The front door has no invite list.',
      suggestion: 'Set the INVITED_EMAILS secret (comma-separated email addresses).',
    });
  }
  const invited = env.INVITED_EMAILS.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  if (!invited.includes(email.trim().toLowerCase())) {
    throw new StructuredError({
      code: 'FRONT_DOOR_NOT_INVITED',
      message: `${email} is not invited to Renku Cloud yet.`,
      suggestion: 'Ask the Renku team for an invite, then sign in again.',
    });
  }
}
