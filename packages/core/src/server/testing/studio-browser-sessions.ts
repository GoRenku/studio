import type { RenkuConfigPathOptions } from '../config/index.js';
import { LocalStudioBrowserSessions, writeLocalStudioBrowserSessions } from '../account-state/local-studio-browser-sessions.js';
import type { StudioBrowserSession } from '../studio-coordination/browser-sessions.js';
import { claimStudioRuntimeDescriptor, readStudioRuntimeDescriptor } from '../studio-coordination/runtime-descriptor.js';

export type StudioTabInput = Partial<StudioBrowserSession> & Pick<StudioBrowserSession, 'focus'>;

/**
 * Records a Studio tab the way the local Studio server does when a tab
 * connects or reports a change: as presence held by the running server. It
 * claims a runtime descriptor when no server is recorded yet, and replaces a
 * tab with the same browser session.
 */
export async function recordStudioTab(options: RenkuConfigPathOptions & { homeDir: string }, tab: StudioTabInput): Promise<StudioBrowserSession> {
  const runtime = (await readStudioRuntimeDescriptor(options))
    ?? (await claimStudioRuntimeDescriptor({ ...options, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' }));
  const now = new Date().toISOString();
  const session: StudioBrowserSession = {
    browserSessionId: 'studio_browser_one',
    engagement: 'focused',
    engagedAt: now,
    lastActivityAt: now,
    connection: 'open',
    closedAt: null,
    ...tab,
  };
  const others = (await new LocalStudioBrowserSessions(options).list()).filter((existing) => existing.browserSessionId !== session.browserSessionId);
  await writeLocalStudioBrowserSessions({ serverInstanceId: runtime.serverInstanceId, updatedAt: now, sessions: [...others, session] }, options);
  return session;
}
