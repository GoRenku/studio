import type {
  StudioBrowserSessionActiveEvent,
  StudioEvent,
  StudioFocus,
  StudioProjectRef,
} from './events.js';

/** A Studio tab counts as live for two minutes after it last reported activity. */
export const BROWSER_SESSION_STALE_AFTER_MS = 120_000;

/** The focus a Studio event reports for one tab. */
export interface BrowserSessionFocusReport {
  browserSessionId: string;
  focus: StudioFocus;
  projectRef?: StudioProjectRef;
  activityKind: StudioBrowserSessionActiveEvent['activityKind'];
  /** A focused report replaces the tab's earlier one; a passive one only fills in a tab with none. */
  replacesEarlier: boolean;
}

/** The tab whose activity a Studio event reports: its own activity reports, and the focus changes it reported. */
export function browserSessionOfActivity(event: StudioEvent): string | null {
  if (event.type === 'studio.browserSessionActive') {
    return event.browserSessionId;
  }
  if (event.type === 'studio.focusChanged' && event.source.kind === 'studio') {
    return event.source.browserSessionId ?? null;
  }
  return null;
}

/**
 * The focus a Studio event reports for its tab, if any. Passive activity
 * proves a tab live without changing which tab the person engaged last, so
 * only a focused report or a focus change replaces an earlier report.
 */
export function readBrowserSessionFocusReport(event: StudioEvent): BrowserSessionFocusReport | null {
  if (event.type === 'studio.browserSessionActive') {
    return event.focus
      ? {
          browserSessionId: event.browserSessionId,
          focus: event.focus,
          projectRef: event.projectRef,
          activityKind: event.activityKind,
          replacesEarlier: event.activityKind === 'focused',
        }
      : null;
  }
  const browserSessionId = browserSessionOfActivity(event);
  if (event.type === 'studio.focusChanged' && browserSessionId) {
    return {
      browserSessionId,
      focus: event.focus,
      projectRef: event.projectRef,
      activityKind: 'focused',
      replacesEarlier: true,
    };
  }
  return null;
}

/**
 * Records a tab's latest activity: its own activity reports, and the focus
 * changes it reported, which prove it live as a focused tab. The latest
 * entry also says which project the tab was on.
 */
export function recordBrowserSessionActivity(
  activity: Map<string, StudioBrowserSessionActiveEvent>,
  event: StudioEvent
): void {
  if (event.type === 'studio.browserSessionActive') {
    activity.set(event.browserSessionId, event);
    return;
  }
  const browserSessionId = browserSessionOfActivity(event);
  if (event.type === 'studio.focusChanged' && browserSessionId) {
    activity.set(browserSessionId, {
      ...event,
      type: 'studio.browserSessionActive',
      browserSessionId,
      activityKind: 'focused',
    });
  }
}

export function isLiveBrowserSessionActivity(
  activity: StudioBrowserSessionActiveEvent,
  now: Date
): boolean {
  return now.getTime() - Date.parse(activity.createdAt) <= BROWSER_SESSION_STALE_AFTER_MS;
}

/** Whether a live Studio tab last reported being on this project. */
export function hasLiveBrowserSessionOnProject(
  events: StudioEvent[],
  projectId: string,
  now: Date
): boolean {
  const activity = new Map<string, StudioBrowserSessionActiveEvent>();
  for (const event of events) {
    recordBrowserSessionActivity(activity, event);
  }
  return [...activity.values()].some(
    (latest) => latest.projectRef?.id === projectId && isLiveBrowserSessionActivity(latest, now)
  );
}
