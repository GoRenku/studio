import { afterEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_CONNECTION_CLOSE_CODES, STUDIO_CONNECTION_MAX_CONNECTIONS } from '@gorenku/studio-core/client';
import type { StudioBrowserSession, StudioEvent } from '@gorenku/studio-core/server';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { openTestCloud, TEST_ORIGIN, type TestCloud } from '../testing/test-cloud.js';
import type { TestWebSocket } from '../testing/websocket-stand-ins.js';

const projectRef = { name: 'the-nave', id: 'project_nave', storageRoot: '/renku-cloud/acct' };
const storyArc = { screen: 'movieStudio', selection: { type: 'storyArc' } } as const;

function messagesOf(socket: TestWebSocket): unknown[] {
  return socket.received.map((data) => (data === 'pong' ? 'pong' : JSON.parse(String(data))));
}

async function openTab(cloud: TestCloud, browserSessionId = 'studio_browser_one') {
  const browser = await cloud.browser();
  const { response, socket } = await browser.openStudioConnection({ browserSessionId });
  expect(response.status).toBe(101);
  socket!.send(JSON.stringify({ type: 'studio.connection.open', engaged: true, presence: { projectRef, focus: storyArc, engagement: 'focused' } }));
  await cloud.accountObjects.settleWebSockets();
  return { browser, socket: socket! };
}

async function tabs(cloud: TestCloud): Promise<StudioBrowserSession[]> {
  return await unwrapRpc(cloud.accountObjects.getByName(cloud.accountId).listStudioBrowserSessions());
}

describe('Studio connections in Renku Cloud', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('refuses an upgrade without Upgrade or from another origin, and closes a wrong token or a signed-out request with 4401', async () => {
    const cloud = await openTestCloud();
    const browser = await cloud.browser();

    expect((await browser.fetch('/studio-api/studio/connection?browserSessionId=one')).status).toBe(426);
    expect((await browser.openStudioConnection({ browserSessionId: 'one', origin: 'https://elsewhere.test' })).response.status).toBe(403);

    const wrongToken = await browser.openStudioConnection({ browserSessionId: 'one', token: 'not-the-token' });
    expect(wrongToken.socket?.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.signedOut);

    const signedOut = await cloud.fetch('/studio-api/studio/connection?browserSessionId=one', { headers: { Origin: TEST_ORIGIN, Upgrade: 'websocket' } });
    expect(signedOut.status).toBe(101);
    expect((signedOut as Response & { webSocket: TestWebSocket }).webSocket.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.signedOut);
  });

  it('opens from the end of the log, records the tab, and pushes each event appended after', async () => {
    const cloud = await openTestCloud();
    const { socket } = await openTab(cloud);
    expect(messagesOf(socket)).toEqual([expect.objectContaining({ type: 'studio.connection.events', events: [], resetCursor: true })]);
    expect(await tabs(cloud)).toEqual([expect.objectContaining({ browserSessionId: 'studio_browser_one', connection: 'open', projectRef })]);
    await expect(unwrapRpc(cloud.accountObjects.getByName(cloud.accountId).focusedProjectName())).resolves.toBe('the-nave');

    const event: StudioEvent = {
      id: 'studio_event_changed', version: '0.1.0', createdAt: new Date().toISOString(),
      type: 'studio.projectResourcesChanged', projectRef, resourceKeys: ['project-library'], source: { kind: 'cli', command: 'test' },
    };
    // A ProjectObject's Core appends this way.
    await unwrapRpc(cloud.accountObjects.getByName(cloud.accountId).appendStudioEvent(event));

    expect(messagesOf(socket).at(-1)).toMatchObject({ type: 'studio.connection.events', events: [{ id: 'studio_event_changed' }], resetCursor: false });
  });

  it('answers pings while the account object sleeps, and wakes it for a message', async () => {
    const cloud = await openTestCloud();
    const { socket } = await openTab(cloud);
    cloud.accountObjects.hibernate(cloud.accountId);

    socket.send('ping');
    expect(socket.received.at(-1)).toBe('pong');
    expect(cloud.accountObjects.instance(cloud.accountId)).toBeUndefined();

    socket.send(JSON.stringify({ type: 'studio.connection.presence', engaged: true, presence: { focus: { screen: 'projectLibrary' }, engagement: 'focused' } }));
    await cloud.accountObjects.settleWebSockets();
    expect(cloud.accountObjects.instance(cloud.accountId)).toBeDefined();
    expect(await tabs(cloud)).toEqual([expect.objectContaining({ focus: { screen: 'projectLibrary' } })]);
  });

  it('marks a dropped tab lost and one that said goodbye ended', async () => {
    const cloud = await openTestCloud();
    const dropped = await openTab(cloud, 'studio_browser_dropped');
    const leaving = await openTab(cloud, 'studio_browser_leaving');

    dropped.socket.close(1006, 'network');
    leaving.socket.send(JSON.stringify({ type: 'studio.connection.close' }));
    await cloud.accountObjects.settleWebSockets();

    const byId = Object.fromEntries((await tabs(cloud)).map((tab) => [tab.browserSessionId, tab.connection]));
    expect(byId).toEqual({ studio_browser_dropped: 'lost', studio_browser_leaving: 'ended' });
    expect(leaving.socket.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.normal);
  });

  it('renews each connection after 50 to 70 minutes, closes a silent one, and keeps its alarm only while tabs are connected', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const cloud = await openTestCloud();
    const pinging = await openTab(cloud, 'studio_browser_pinging');
    const silent = await openTab(cloud, 'studio_browser_silent');
    const storage = cloud.accountObjects.storage(cloud.accountId);
    expect(await storage.getAlarm()).not.toBeNull();

    vi.advanceTimersByTime(4 * 60_000);
    pinging.socket.send('ping');
    await cloud.accountObjects.fireAlarm(cloud.accountId);
    await cloud.accountObjects.settleWebSockets();
    expect(silent.socket.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.goingAway);
    expect(pinging.socket.closeEvent).toBeNull();
    expect((await tabs(cloud)).find((tab) => tab.browserSessionId === 'studio_browser_silent')?.connection).toBe('lost');

    vi.advanceTimersByTime(70 * 60_000);
    pinging.socket.send('ping');
    await cloud.accountObjects.fireAlarm(cloud.accountId);
    expect(pinging.socket.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.connectionAged);
    expect(await storage.getAlarm()).toBeNull();
  });

  it('with two tabs on two Projects: both get events, the agent sees the tab used last, reconnecting in the other order keeps it, closing it hands over', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const cloud = await openTestCloud();
    const browser = await cloud.browser();
    const harbor = { name: 'the-harbor', id: 'project_harbor', storageRoot: '/renku-cloud/acct' };
    const open = async (browserSessionId: string, project: typeof projectRef, engaged: boolean) => {
      const { socket } = await browser.openStudioConnection({ browserSessionId });
      socket!.send(JSON.stringify({ type: 'studio.connection.open', after: '0', engaged, presence: { projectRef: project, focus: storyArc, engagement: engaged ? 'focused' : 'hidden' } }));
      await cloud.accountObjects.settleWebSockets();
      vi.advanceTimersByTime(1_000);
      return socket!;
    };
    const current = async () => await unwrapRpc(cloud.accountObjects.getByName(cloud.accountId).focusedProjectName());
    const harborTab = await open('studio_browser_harbor', harbor, true);
    const naveTab = await open('studio_browser_nave', projectRef, true);
    expect(await current()).toBe('the-nave');

    await unwrapRpc(cloud.accountObjects.getByName(cloud.accountId).appendStudioEvent({
      id: 'studio_event_both', version: '0.1.0', createdAt: new Date().toISOString(),
      type: 'studio.projectResourcesChanged', projectRef, resourceKeys: ['project-library'], source: { kind: 'cli', command: 'test' },
    }));
    for (const tab of [harborTab, naveTab]) {
      expect(messagesOf(tab).at(-1)).toMatchObject({ events: [{ id: 'studio_event_both' }] });
    }

    // A deploy drops both; the harbor tab reconnects first.
    naveTab.close(1006, 'reset');
    harborTab.close(1006, 'reset');
    await cloud.accountObjects.settleWebSockets();
    await open('studio_browser_harbor', harbor, false);
    const naveAgain = await open('studio_browser_nave', projectRef, false);
    expect(await current()).toBe('the-nave');

    naveAgain.send(JSON.stringify({ type: 'studio.connection.close' }));
    await cloud.accountObjects.settleWebSockets();
    expect(await current()).toBe('the-harbor');
  });

  it(`refuses connection ${STUDIO_CONNECTION_MAX_CONNECTIONS + 1} of one account with 4429`, async () => {
    const cloud = await openTestCloud();
    const browser = await cloud.browser();
    for (let index = 0; index < STUDIO_CONNECTION_MAX_CONNECTIONS; index += 1) {
      const { socket } = await browser.openStudioConnection({ browserSessionId: `studio_browser_${index}` });
      expect(socket?.closeEvent).toBeNull();
    }
    const { socket } = await browser.openStudioConnection({ browserSessionId: 'studio_browser_extra' });
    expect(socket?.closeEvent?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.tooManyConnections);
  });
});
