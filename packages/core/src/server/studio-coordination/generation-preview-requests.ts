import type { MediaGenerationPreviewResource } from '../../client/index.js';
import { hasLiveStudioBrowserSessionOnProject, type StudioBrowserSession } from './browser-sessions.js';
import type {
  StudioEvent,
  StudioGenerationPreviewDelivery,
  StudioGenerationPreviewsRequestedEvent,
  StudioWaitingGenerationPreviews,
} from './events.js';

/** A preview is delivered only when a live Studio tab is on its project; otherwise it waits for one. */
export function decideGenerationPreviewDelivery(
  sessions: readonly StudioBrowserSession[],
  projectId: string,
  now: Date
): StudioGenerationPreviewDelivery {
  return hasLiveStudioBrowserSessionOnProject(sessions, projectId, now) ? 'delivered' : 'waiting';
}

/**
 * The project's preview requests that no tab has shown, oldest first, with
 * their previews merged into one list. A later preview of the same request
 * document replaces the earlier one, so a tab shows each document once.
 */
export function projectWaitingGenerationPreviews(
  events: StudioEvent[],
  projectId: string
): StudioWaitingGenerationPreviews {
  const shown = new Set<string>();
  for (const event of events) {
    if (event.type === 'studio.generationPreviewsShown') {
      for (const requestEventId of event.requestEventIds) {
        shown.add(requestEventId);
      }
    }
  }
  const waiting = events.filter(
    (event): event is StudioGenerationPreviewsRequestedEvent =>
      event.type === 'studio.generationPreviewsRequested' &&
      event.projectRef.id === projectId &&
      !shown.has(event.id)
  );
  const previews = new Map<string, MediaGenerationPreviewResource>();
  for (const request of waiting) {
    for (const [index, preview] of request.previews.entries()) {
      const key = preview.documentPath ?? `${request.id}#${index}`;
      previews.delete(key);
      previews.set(key, preview);
    }
  }
  return {
    requestEventIds: waiting.map((request) => request.id),
    previews: [...previews.values()],
  };
}
