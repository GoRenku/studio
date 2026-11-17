import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_PATH,
  STUDIO_CONNECTION_PING,
  STUDIO_CONNECTION_PONG,
} from '@gorenku/studio-core/client';
import {
  claimStudioRuntimeDescriptor,
  createStudioCoordinationService,
  currentCoreHost,
  type StudioBrowserSession,
} from '@gorenku/studio-core/server';
import { LocalStudioBrowserSessionStore } from './local-browser-session-store.js';
import { attachStudioConnections, type StudioConnections } from './studio-connections.js';

const projectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };
const storyArc = { screen: 'movieStudio', selection: { type: 'storyArc' } } as const;

describe('local Studio connections', () => {
  let homeDir: string;
  let server: Server;
  let connections: StudioConnections;
  let origin: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-connections-'));
    server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const runtime = await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: origin });
    const store = new LocalStudioBrowserSessionStore({ homeDir });
    await store.attachServer(runtime.serverInstanceId);
    connections = attachStudioConnections({ server, token: { value: 'token' }, store, homeDir });
  });

  afterEach(async () => {
    connections.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  function connect(query: { token?: string; browserSessionId?: string } = {}, headers: Record<string, string> = { Origin: origin }) {
    const params = new URLSearchParams({ token: query.token ?? 'token', browserSessionId: query.browserSessionId ?? 'studio_browser_one' });
    const socket = new WebSocket(`${origin.replace('http', 'ws')}${STUDIO_CONNECTION_PATH}?${params}`, { headers });
    const messages: unknown[] = [];
    socket.on('message', (data) => messages.push(data.toString() === STUDIO_CONNECTION_PONG ? STUDIO_CONNECTION_PONG : JSON.parse(data.toString())));
    const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)));
    const opened = new Promise<void>((resolve, reject) => {
      socket.on('open', () => resolve());
      socket.on('error', reject);
    });
    return { socket, messages, closed, opened };
  }

  async function waitFor<T>(read: () => T | undefined | Promise<T | undefined>, timeoutMs = 3_000): Promise<T> {
    const started = Date.now();
    for (;;) {
      const value = await read();
      if (value !== undefined) return value;
      if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting.');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  it('closes a connection with a wrong token with 4401', async () => {
    const { closed } = connect({ token: 'wrong' });
    expect(await closed).toBe(STUDIO_CONNECTION_CLOSE_CODES.signedOut);
  });

  it('refuses an upgrade from another origin', async () => {
    const { opened } = connect({}, { Origin: 'http://evil.example' });
    await expect(opened).rejects.toThrow(/403/);
  });

  it('opens with a catch-up, sends events written to the log after it, answers pings and records the tab', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    const { socket, messages, opened, closed } = connect();
    await opened;
    socket.send(JSON.stringify({ type: 'studio.connection.open', engaged: true, presence: { projectRef, focus: storyArc, engagement: 'focused' } }));
    const catchUp = await waitFor(() => messages[0] as { type: string; resetCursor: boolean } | undefined);
    expect(catchUp).toMatchObject({ type: 'studio.connection.events', events: [], resetCursor: true });

    const appended = await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged', projectRef, resourceKeys: ['project-library'], source: { kind: 'cli', command: 'test' },
    });
    const pushed = await waitFor(() => messages.find((message) => (message as { events?: { id: string }[] }).events?.[0]?.id === appended.id));
    expect(pushed).toMatchObject({ type: 'studio.connection.events', resetCursor: false });

    socket.send(STUDIO_CONNECTION_PING);
    await waitFor(() => messages.includes(STUDIO_CONNECTION_PONG) || undefined);

    const tabs = () => currentCoreHost().account({ homeDir }).studioBrowserSessions.list();
    const sessionWhere = (connection: StudioBrowserSession['connection']) => async () =>
      (await tabs()).find((session) => session.connection === connection);
    expect(await waitFor(sessionWhere('open'))).toMatchObject({ browserSessionId: 'studio_browser_one', engagement: 'focused', projectRef });

    socket.close();
    await closed;
    expect(await waitFor(sessionWhere('lost'))).toMatchObject({ browserSessionId: 'studio_browser_one' });
  });
});
