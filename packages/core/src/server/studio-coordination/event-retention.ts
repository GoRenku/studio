import { STUDIO_EVENT_STORE_KEPT_EVENTS } from '../account-state/account-state-store.js';
import type { StudioEvent } from './events.js';

/**
 * The positions of the log entries a compaction keeps: the newest events,
 * and every generation preview request no tab has shown yet, which waits in
 * the log until a tab opens its Project. `entries` is the log in order, null
 * for an entry that no longer passes validation.
 */
export function selectRetainedStudioEvents(entries: ReadonlyArray<StudioEvent | null>): Set<number> {
  const retained = new Set<number>();
  for (let index = Math.max(0, entries.length - STUDIO_EVENT_STORE_KEPT_EVENTS); index < entries.length; index += 1) {
    retained.add(index);
  }
  for (const position of unshownPreviewRequestPositions(entries)) {
    retained.add(position);
  }
  return retained;
}

function unshownPreviewRequestPositions(entries: ReadonlyArray<StudioEvent | null>): number[] {
  const shown = new Set<string>();
  for (const event of entries) {
    if (event?.type === 'studio.generationPreviewsShown') {
      for (const requestEventId of event.requestEventIds) {
        shown.add(requestEventId);
      }
    }
  }
  const positions: number[] = [];
  entries.forEach((event, index) => {
    if (event?.type === 'studio.generationPreviewsRequested' && !shown.has(event.id)) {
      positions.push(index);
    }
  });
  return positions;
}
