import type { StudioBrowserEngagement, StudioSelection } from '../../client/index.js';
import type { StudioFocus, StudioProjectRef } from './events.js';

/** A tab whose connection was lost without a goodbye stays live this long, so a short drop never moves the current tab. */
export const STUDIO_BROWSER_SESSION_GRACE_MS = 120_000;

/** A connection that has not pinged for this long is closed by its server and counts as lost. */
export const STUDIO_CONNECTION_SILENT_AFTER_MS = 180_000;

/** What a Studio tab reports about itself. */
export interface StudioBrowserPresence {
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
  engagement: StudioBrowserEngagement;
}

/**
 * What the Studio server knows about one tab now. `engagedAt` is the last
 * time the person used the tab: its window gained focus, it became visible in
 * a focused window, its selection changed, or it applied a focus request.
 * Reconnecting never changes it. `connection` is `lost` when the connection
 * went away without a goodbye and `ended` when the tab said goodbye.
 */
export interface StudioBrowserSession extends StudioBrowserPresence {
  browserSessionId: string;
  engagedAt: string | null;
  lastActivityAt: string;
  connection: 'open' | 'lost' | 'ended';
  closedAt: string | null;
}

/** The Project and selection a live Studio tab shows in Movie Studio. */
export interface LiveMovieStudioFocus {
  projectRef: StudioProjectRef;
  selection: StudioSelection;
}

export function isLiveStudioBrowserSession(session: StudioBrowserSession, now: Date): boolean {
  if (session.connection === 'open') {
    return true;
  }
  if (session.connection === 'ended' || session.closedAt === null) {
    return false;
  }
  return now.getTime() - Date.parse(session.closedAt) <= STUDIO_BROWSER_SESSION_GRACE_MS;
}

/**
 * The live tab the person used last. A tab that was ever engaged ranks
 * above one only ever visible, which ranks above one only ever hidden;
 * engaged tabs rank by when they were engaged, and ties go to the latest
 * activity.
 */
export function findCurrentStudioBrowserSession(
  sessions: readonly StudioBrowserSession[],
  now: Date
): StudioBrowserSession | null {
  let current: StudioBrowserSession | null = null;
  for (const session of sessions) {
    if (isLiveStudioBrowserSession(session, now) && (!current || compareSessions(session, current) > 0)) {
      current = session;
    }
  }
  return current;
}

/** The Movie Studio focus of the tab the person used last; null when no live tab shows a Project in Movie Studio. */
export function findLiveMovieStudioFocus(
  sessions: readonly StudioBrowserSession[],
  now: Date
): LiveMovieStudioFocus | null {
  const current = findCurrentStudioBrowserSession(sessions, now);
  if (!current || current.focus.screen !== 'movieStudio' || !current.projectRef) {
    return null;
  }
  return { projectRef: current.projectRef, selection: current.focus.selection };
}

/** Whether a live Studio tab is on this Project. */
export function hasLiveStudioBrowserSessionOnProject(
  sessions: readonly StudioBrowserSession[],
  projectId: string,
  now: Date
): boolean {
  return sessions.some((session) => session.projectRef?.id === projectId && isLiveStudioBrowserSession(session, now));
}

function compareSessions(left: StudioBrowserSession, right: StudioBrowserSession): number {
  const rankDifference = sessionRank(left) - sessionRank(right);
  if (rankDifference !== 0) {
    return rankDifference;
  }
  const engagedDifference = timeOf(left.engagedAt) - timeOf(right.engagedAt);
  if (engagedDifference !== 0) {
    return engagedDifference;
  }
  return Date.parse(left.lastActivityAt) - Date.parse(right.lastActivityAt);
}

function sessionRank(session: StudioBrowserSession): number {
  if (session.engagedAt !== null) {
    return 3;
  }
  return session.engagement === 'hidden' ? 1 : 2;
}

function timeOf(value: string | null): number {
  return value === null ? 0 : Date.parse(value);
}
