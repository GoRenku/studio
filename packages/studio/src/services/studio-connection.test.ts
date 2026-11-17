// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_CONNECTION_CLOSE_CODES, STUDIO_CONNECTION_PING_INTERVAL_MS } from '@gorenku/studio-core/client';
import { openStudioConnection, reconnectDelay, type StudioConnectionOptions } from './studio-connection';
import type { StudioBrowserPresence } from './studio-current-contracts';

/** A browser WebSocket the test opens and closes by hand. */
class SocketDouble {
  readyState: number = WebSocket.CONNECTING;
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(readonly url: string) {}

  send(data: string) { this.sent.push(data); }
  close() { this.readyState = WebSocket.CLOSED; }
  open() { this.readyState = WebSocket.OPEN; this.onopen?.(); }
  drop(code: number) { this.readyState = WebSocket.CLOSED; this.onclose?.({ code }); }
  messages() { return this.sent.filter((data) => data !== 'ping').map((data) => JSON.parse(data) as Record<string, unknown>); }
}

const presence: StudioBrowserPresence = { focus: { screen: 'projectLibrary' }, engagement: 'focused' };

describe('the Studio connection', () => {
  let sockets: SocketDouble[];
  let options: StudioConnectionOptions;
  let unavailable: boolean[];
  let reloads: number;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    sockets = [];
    unavailable = [];
    reloads = 0;
    window.__RENKU_STUDIO_BOOTSTRAP__ = { studioApiToken: 'token', edition: 'cloud' };
    options = {
      browserSessionId: 'studio_browser_one',
      readPresence: () => presence,
      onEvents: vi.fn(),
      onUnavailableChange: (value) => unavailable.push(value),
      onReloadRequired: () => { reloads += 1; },
      random: () => 1,
      createSocket: (url) => {
        const socket = new SocketDouble(url);
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
    };
  });

  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('opens with the token and browser session, counts only the page-load open as engagement, and reconnects with its cursor', async () => {
    const connection = openStudioConnection(options);
    expect(sockets[0]!.url).toMatch(/\/studio-api\/studio\/connection\?token=token&browserSessionId=studio_browser_one$/);
    sockets[0]!.open();
    expect(sockets[0]!.messages()).toEqual([{ type: 'studio.connection.open', engaged: true, presence }]);
    sockets[0]!.onmessage?.({ data: JSON.stringify({ type: 'studio.connection.events', events: [], nextCursor: '42', warnings: [], resetCursor: true }) });

    sockets[0]!.drop(1006);
    await vi.advanceTimersByTimeAsync(10_000);
    sockets[1]!.open();
    expect(sockets[1]!.messages()).toEqual([{ type: 'studio.connection.open', after: '42', engaged: false, presence }]);
    connection.close();
  });

  it('pings every 30 s while open', async () => {
    openStudioConnection(options);
    sockets[0]!.open();
    await vi.advanceTimersByTimeAsync(STUDIO_CONNECTION_PING_INTERVAL_MS * 2);
    expect(sockets[0]!.sent.filter((data) => data === 'ping')).toHaveLength(2);
  });

  it('spreads the first reconnect over 10 s and backs off to 30 s with full jitter', () => {
    expect(reconnectDelay(1, () => 1)).toBe(10_000);
    expect(reconnectDelay(1, () => 0.5)).toBe(5_000);
    expect(reconnectDelay(2, () => 1)).toBe(4_000);
    expect(reconnectDelay(4, () => 1)).toBe(16_000);
    expect(reconnectDelay(5, () => 1)).toBe(30_000);
    expect(reconnectDelay(9, () => 0)).toBe(0);
  });

  it('reloads for 4401 and 4403, and stops reconnecting', async () => {
    for (const code of [STUDIO_CONNECTION_CLOSE_CODES.signedOut, STUDIO_CONNECTION_CLOSE_CODES.notMember]) {
      sockets = [];
      openStudioConnection(options);
      sockets[0]!.drop(code);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sockets).toHaveLength(1);
    }
    expect(reloads).toBe(2);
  });

  it('renews at once on 4408, and waits 4 to 6 minutes on 4429', async () => {
    openStudioConnection(options);
    sockets[0]!.open();
    sockets[0]!.drop(STUDIO_CONNECTION_CLOSE_CODES.connectionAged);
    expect(sockets).toHaveLength(2);

    sockets[1]!.drop(STUDIO_CONNECTION_CLOSE_CODES.tooManyConnections);
    await vi.advanceTimersByTimeAsync(6 * 60_000 - 1);
    expect(sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(3);
  });

  it('shows the banner after 5 failed attempts in a row, keeps trying, and hides it once open', async () => {
    openStudioConnection(options);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      sockets.at(-1)!.drop(STUDIO_CONNECTION_CLOSE_CODES.tryAgainLater);
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(unavailable).toEqual([true]);
    sockets.at(-1)!.open();
    expect(unavailable).toEqual([true, false]);
  });

  it('tries early when the browser comes back online, at most once every 10 s', async () => {
    openStudioConnection(options);
    sockets[0]!.drop(1006);
    window.dispatchEvent(new Event('online'));
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(9_000);
    sockets.splice(0);
    await vi.advanceTimersByTimeAsync(1_001);
    expect(sockets).toHaveLength(1);
  });

  it('sends presence at most every 500 ms with the latest state, and an applied focus request at once', async () => {
    const connection = openStudioConnection(options);
    sockets[0]!.open();
    connection.reportPresence({ engaged: true });
    connection.reportPresence({ engaged: false });
    connection.reportPresence({ engaged: false });
    expect(sockets[0]!.messages().filter((message) => message.type === 'studio.connection.presence')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(sockets[0]!.messages().filter((message) => message.type === 'studio.connection.presence')).toEqual([
      { type: 'studio.connection.presence', engaged: true, presence },
      { type: 'studio.connection.presence', engaged: false, presence },
    ]);
    connection.reportPresence({ engaged: true, appliedRequestId: 'studio_event_request' });
    expect(sockets[0]!.messages().at(-1)).toEqual({ type: 'studio.connection.presence', engaged: true, appliedRequestId: 'studio_event_request', presence });
  });

  it('carries engagement reported while disconnected into the next open', async () => {
    const connection = openStudioConnection(options);
    sockets[0]!.open();
    sockets[0]!.drop(1006);
    connection.reportPresence({ engaged: true });
    await vi.advanceTimersByTimeAsync(10_000);
    sockets[1]!.open();
    expect(sockets[1]!.messages()).toEqual([{ type: 'studio.connection.open', engaged: true, presence }]);
  });

  it('says goodbye on page hide and stops reconnecting', async () => {
    openStudioConnection(options);
    sockets[0]!.open();
    window.dispatchEvent(new Event('pagehide'));
    expect(sockets[0]!.messages().at(-1)).toEqual({ type: 'studio.connection.close' });
    sockets[0]!.drop(STUDIO_CONNECTION_CLOSE_CODES.normal);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
  });
});
