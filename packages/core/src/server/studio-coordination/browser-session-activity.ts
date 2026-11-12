import type { StudioBrowserSessionActiveEvent, StudioEvent } from './events.js';

/** A Studio tab counts as live for two minutes after it last reported activity. */
export const BROWSER_SESSION_STALE_AFTER_MS = 120_000;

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
  if (event.type !== 'studio.focusChanged') {
    return;
  }
  const browserSessionId = event.source.kind === 'studio'
    ? event.source.browserSessionId
    : undefined;
  if (browserSessionId) {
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
