import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStudioBrowserSessions, writeLocalStudioBrowserSessions } from '../account-state/local-studio-browser-sessions.js';
import {
  STUDIO_BROWSER_SESSION_GRACE_MS,
  findCurrentStudioBrowserSession,
  findLiveMovieStudioFocus,
  hasLiveStudioBrowserSessionOnProject,
  isLiveStudioBrowserSession,
  type StudioBrowserSession,
} from './browser-sessions.js';
import { claimStudioRuntimeDescriptor, resolveStudioRuntimeDescriptorPath } from './runtime-descriptor.js';

const now = new Date('2026-11-17T12:00:00.000Z');
const urbanBasilica = { name: 'urban-basilica', id: 'project_urban', storageRoot: '/projects' };
const harborFilm = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };

function minutesAgo(minutes: number): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}

function tab(overrides: Partial<StudioBrowserSession>): StudioBrowserSession {
  return {
    browserSessionId: 'studio_browser_a',
    projectRef: urbanBasilica,
    focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
    engagement: 'visible',
    engagedAt: null,
    lastActivityAt: minutesAgo(1),
    connection: 'open',
    closedAt: null,
    ...overrides,
  };
}

describe('Studio tab presence', () => {
  it('counts a lost tab as live through the grace window, and an ended one never', () => {
    expect(isLiveStudioBrowserSession(tab({ connection: 'lost', closedAt: new Date(now.getTime() - STUDIO_BROWSER_SESSION_GRACE_MS).toISOString() }), now)).toBe(true);
    expect(isLiveStudioBrowserSession(tab({ connection: 'lost', closedAt: new Date(now.getTime() - STUDIO_BROWSER_SESSION_GRACE_MS - 1).toISOString() }), now)).toBe(false);
    expect(isLiveStudioBrowserSession(tab({ connection: 'ended', closedAt: now.toISOString() }), now)).toBe(false);
  });

  it('ranks an engaged tab above a visible one, a visible one above a hidden one, and engaged tabs by when they were used', () => {
    const neverUsedVisible = tab({ browserSessionId: 'visible', engagement: 'visible', lastActivityAt: minutesAgo(0) });
    const neverUsedHidden = tab({ browserSessionId: 'hidden', engagement: 'hidden', lastActivityAt: minutesAgo(0) });
    const usedEarlier = tab({ browserSessionId: 'earlier', engagement: 'hidden', engagedAt: minutesAgo(30) });
    const usedLater = tab({ browserSessionId: 'later', engagement: 'hidden', engagedAt: minutesAgo(10) });

    expect(findCurrentStudioBrowserSession([neverUsedHidden, neverUsedVisible], now)?.browserSessionId).toBe('visible');
    expect(findCurrentStudioBrowserSession([neverUsedVisible, usedEarlier], now)?.browserSessionId).toBe('earlier');
    expect(findCurrentStudioBrowserSession([usedLater, usedEarlier, neverUsedVisible], now)?.browserSessionId).toBe('later');
  });

  it('has no Movie Studio focus when the tab used last is on the Project Library', () => {
    const library = tab({ browserSessionId: 'library', projectRef: undefined, focus: { screen: 'projectLibrary' }, engagedAt: minutesAgo(1) });
    const film = tab({ browserSessionId: 'film', engagedAt: minutesAgo(5) });

    expect(findLiveMovieStudioFocus([film, library], now)).toBeNull();
    expect(findLiveMovieStudioFocus([film], now)).toEqual({ projectRef: urbanBasilica, selection: { type: 'storyArc' } });
  });

  it('knows which Projects have a live tab', () => {
    const sessions = [tab({ projectRef: harborFilm }), tab({ browserSessionId: 'gone', connection: 'ended', closedAt: minutesAgo(1) })];

    expect(hasLiveStudioBrowserSessionOnProject(sessions, harborFilm.id, now)).toBe(true);
    expect(hasLiveStudioBrowserSessionOnProject(sessions, urbanBasilica.id, now)).toBe(false);
  });
});

describe('local Studio tab presence', () => {
  it('reads the running server\'s tabs, and counts them lost from its last heartbeat once it stops', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-browser-sessions-'));
    const presence = new LocalStudioBrowserSessions({ homeDir });
    await expect(presence.list()).resolves.toEqual([]);

    const runtime = await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' });
    const open = tab({ engagedAt: minutesAgo(2) });
    const ended = tab({ browserSessionId: 'studio_browser_b', connection: 'ended', closedAt: minutesAgo(3) });
    await writeLocalStudioBrowserSessions({ serverInstanceId: runtime.serverInstanceId, updatedAt: now.toISOString(), sessions: [open, ended] }, { homeDir });
    await expect(presence.list()).resolves.toEqual([open, ended]);

    const heartbeatAt = minutesAgo(5);
    await fs.writeFile(resolveStudioRuntimeDescriptorPath({ homeDir }), JSON.stringify({ ...runtime, heartbeatAt }));
    await expect(presence.list()).resolves.toEqual([{ ...open, connection: 'lost', closedAt: heartbeatAt }, ended]);
  });

  it('fails with a structured error for a presence file it cannot read', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-browser-sessions-'));
    await writeLocalStudioBrowserSessions({ serverInstanceId: 'studio_server_x', updatedAt: now.toISOString(), sessions: [] }, { homeDir });
    const file = path.join(homeDir, '.local', 'state', 'renku', 'studio-browser-sessions.json');
    await fs.writeFile(file, '{ not json');

    await expect(new LocalStudioBrowserSessions({ homeDir }).list()).rejects.toMatchObject({ code: 'STUDIO_COORDINATION046' });
  });
});
