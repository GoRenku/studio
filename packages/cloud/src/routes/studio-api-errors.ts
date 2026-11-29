import { StructuredError } from '@gorenku/studio-diagnostics';

/** The Project's object changed (it was deleted, or is being created) while a request that cannot be repeated was on its way. */
export function projectChangedDuringRequest(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_CHANGED',
    message: `The Project ${projectName} changed while this request was on its way.`,
    suggestion: 'Reload the Project Library and try again.',
  });
}

/** A Studio request from a page other than Studio's own. */
export function studioOriginRejected(): StructuredError {
  return new StructuredError({
    code: 'FRONT_DOOR_ORIGIN_REJECTED',
    message: 'Studio requests must come from the Renku Studio page itself.',
  });
}

/** Studio's focus moved to another Project twice while one request read it. */
export function focusMovedDuringRequest(): StructuredError {
  return new StructuredError({
    code: 'CLOUD_STUDIO_FOCUS_CHANGED',
    message: 'Studio\'s focus moved to another Project while this request was on its way.',
    suggestion: 'Try again in a moment.',
  });
}
