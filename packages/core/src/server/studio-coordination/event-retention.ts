import { STUDIO_EVENT_STORE_KEPT_EVENTS } from '../account-state/account-state-store.js';
import { browserSessionOfActivity, readBrowserSessionFocusReport } from './browser-session-activity.js';
import type { StudioEvent } from './events.js';

/** A tab's focus report outlives compaction while the tab reported activity within this time. */
export const STUDIO_BROWSER_SESSION_RETAINED_FOR_MS = 24 * 60 * 60_000;

interface BrowserSessionPositions {
  /** The report the tab's focus comes from when the log is read again. */
  focusReport?: number;
  latestActivity: number;
  latestActivityAt: number;
}

/**
 * The positions of the log entries a compaction keeps: the newest events,
 * and older ones that Studio current and waiting previews still read. Those
 * are, for each tab that reported activity within a day, the report its
 * focus comes from and its latest activity, so the tab the person engaged
 * last stays the current one; and every generation preview request no tab
 * has shown. `entries` is the log in order, null for an entry that no
 * longer passes validation.
 */
export function selectRetainedStudioEvents(
  entries: ReadonlyArray<StudioEvent | null>,
  now: Date
): Set<number> {
  const retained = new Set<number>();
  for (let index = Math.max(0, entries.length - STUDIO_EVENT_STORE_KEPT_EVENTS); index < entries.length; index += 1) {
    retained.add(index);
  }
  for (const position of retainedBrowserSessionPositions(entries, now)) {
    retained.add(position);
  }
  for (const position of unshownPreviewRequestPositions(entries)) {
    retained.add(position);
  }
  return retained;
}

function retainedBrowserSessionPositions(entries: ReadonlyArray<StudioEvent | null>, now: Date): number[] {
  const sessions = new Map<string, BrowserSessionPositions>();
  entries.forEach((event, index) => {
    if (!event) {
      return;
    }
    const activitySession = browserSessionOfActivity(event);
    if (activitySession) {
      const session = sessions.get(activitySession);
      sessions.set(activitySession, {
        focusReport: session?.focusReport,
        latestActivity: index,
        latestActivityAt: Date.parse(event.createdAt),
      });
    }
    const report = readBrowserSessionFocusReport(event);
    const session = report ? sessions.get(report.browserSessionId) : undefined;
    if (report && session && (report.replacesEarlier || session.focusReport === undefined)) {
      session.focusReport = index;
    }
  });
  const oldestKeptActivity = now.getTime() - STUDIO_BROWSER_SESSION_RETAINED_FOR_MS;
  return [...sessions.values()]
    .filter((session) => session.latestActivityAt > oldestKeptActivity)
    .flatMap((session) => session.focusReport === undefined
      ? [session.latestActivity]
      : [session.focusReport, session.latestActivity]);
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
