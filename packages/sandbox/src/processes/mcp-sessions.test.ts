import fs from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusyState } from '../activity/busy-state.js';
import { CommandRuns } from '../agent-tools/command-runs.js';
import type { LinksClient } from '../links/links-client.js';
import type { CloudStorageClient } from '@gorenku/studio-core/server/cloud-saves';
import { isBackgroundMcpRequest } from './mcp-activity.js';
import { createMcpRequestListener, type McpProcessOptions } from './mcp-process.js';
import { SAVED_MCP_SESSION_LIFETIME_MS, SavedMcpSessions } from './mcp-sessions.js';
import { createCloudPanelMediaDelivery } from './panel-media-links.js';

/** What the Codex desktop app advertises at initialize, which lets Renku open its panels. */
const CODEX_APP_CAPABILITIES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };
const CAPABILITIES_TOOL = 'generation.review.capabilities';

let root: string;
let sessionsFolder: string;
let mcp: TestMcpEndpoint;
const clients: Client[] = [];

/** The sandbox's /mcp listener on a loopback port; `restart` swaps in a new listener, as a sandbox that slept and woke has. */
interface TestMcpEndpoint {
  url: URL;
  restart(now?: () => number): void;
  close(): Promise<void>;
}

async function startTestMcpEndpoint(now: () => number = Date.now): Promise<TestMcpEndpoint> {
  const options: McpProcessOptions = {
    panelMediaDelivery: createCloudPanelMediaDelivery({} as LinksClient, 'https://renku.example'),
    agentTools: { runs: new CommandRuns(path.join(root, 'renku-not-run.mjs'), new BusyState()), links: {} as LinksClient, storage: {} as CloudStorageClient },
  };
  let listener: RequestListener = createMcpRequestListener(options, new SavedMcpSessions(sessionsFolder, now));
  const server: Server = createServer((request, response) => listener(request, response));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`),
    restart(restartedNow = now) {
      listener = createMcpRequestListener(options, new SavedMcpSessions(sessionsFolder, restartedNow));
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function connect(name: 'codex-mcp-client' | 'claude-code'): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
  const client = new Client({ name, version: '1.0.0' }, { capabilities: name === 'codex-mcp-client' ? (CODEX_APP_CAPABILITIES as never) : {} });
  const transport = new StreamableHTTPClientTransport(mcp.url);
  await client.connect(transport);
  clients.push(client);
  return { client, transport };
}

async function readCapabilities(client: Client): Promise<{ client: { name: string } | null; panel: { status: string } }> {
  const result = (await client.callTool({ name: CAPABILITIES_TOOL, arguments: {} })) as CallToolResult;
  return result.structuredContent as { client: { name: string } | null; panel: { status: string } };
}

async function postRaw(sessionId: string, message: Record<string, unknown>): Promise<Response> {
  const response = await fetch(mcp.url, {
    method: 'POST',
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'Mcp-Session-Id': sessionId },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'raw-1', ...message }),
  });
  await response.text();
  return response;
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-mcp-sessions-'));
  sessionsFolder = path.join(root, 'state', 'mcp-sessions');
  vi.stubEnv('HOME', root);
  vi.stubEnv('XDG_CONFIG_HOME', path.join(root, '.config'));
  vi.stubEnv('XDG_STATE_HOME', path.join(root, '.local', 'state'));
  mcp = await startTestMcpEndpoint();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await mcp.close();
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

describe('saved MCP sessions', () => {
  it('G6: a Codex session saved before a sleep is rebuilt with its client and still passes the panel gate', async () => {
    const { client, transport } = await connect('codex-mcp-client');
    const sessionId = transport.sessionId!;
    expect(await readCapabilities(client)).toMatchObject({ client: { name: 'codex-mcp-client' }, panel: { status: 'advertised' } });
    expect(JSON.parse(await fs.readFile(path.join(sessionsFolder, `${sessionId}.json`), 'utf8'))).toMatchObject({
      sessionId,
      initialize: { clientInfo: { name: 'codex-mcp-client' }, capabilities: CODEX_APP_CAPABILITIES },
    });

    mcp.restart();

    expect(await readCapabilities(client)).toMatchObject({ client: { name: 'codex-mcp-client' }, panel: { status: 'advertised' } });
    expect(transport.sessionId).toBe(sessionId);
  });

  it('G6: calls that arrive together after a sleep share one rebuilt session', async () => {
    const { client } = await connect('claude-code');
    mcp.restart();

    const answers = await Promise.all([readCapabilities(client), readCapabilities(client), client.listTools()]);

    expect(answers[0]).toMatchObject({ client: { name: 'claude-code' }, panel: { status: 'unavailable' } });
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2].tools.map((tool) => tool.name)).toContain(CAPABILITIES_TOOL);
  });

  it('rebuilds one session once however many calls ask for it at the same time', async () => {
    const saved = new SavedMcpSessions(sessionsFolder);
    const sessionId = '00000000-0000-4000-8000-000000000001';
    await saved.save(sessionId, { method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1.0.0' } } });
    let opened = 0;
    const openTransport = (id: string) => {
      opened += 1;
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => id });
      void new McpServer({ name: 'test', version: '1.0.0' }).connect(transport);
      return transport;
    };

    const [first, second] = await Promise.all([saved.rebuild(sessionId, openTransport), saved.rebuild(sessionId, openTransport)]);

    expect(opened).toBe(1);
    expect(first).toBe(second);
    expect(first?.sessionId).toBe(sessionId);
  });

  it('forgets a session seven days after it was saved, and one its client ended', async () => {
    const savedAt = Date.parse('2026-11-01T09:00:00.000Z');
    await mcp.close();
    mcp = await startTestMcpEndpoint(() => savedAt);
    const expiring = await connect('claude-code');
    const ended = await connect('claude-code');
    await ended.transport.terminateSession();
    expect(await fs.readdir(sessionsFolder)).toEqual([`${expiring.transport.sessionId}.json`]);

    mcp.restart(() => savedAt + SAVED_MCP_SESSION_LIFETIME_MS + 1);

    expect((await postRaw(expiring.transport.sessionId!, { method: 'tools/list' })).status).toBe(404);
    expect(await fs.readdir(sessionsFolder)).toEqual([]);
  });

  it('removes expired records when the sandbox starts and keeps the rest', async () => {
    const savedAt = Date.parse('2026-11-01T09:00:00.000Z');
    const initialize = { method: 'initialize' as const, params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1.0.0' } } };
    await new SavedMcpSessions(sessionsFolder, () => savedAt).save('00000000-0000-4000-8000-000000000003', initialize);
    await new SavedMcpSessions(sessionsFolder, () => savedAt + 6 * 24 * 60 * 60_000).save('00000000-0000-4000-8000-000000000004', initialize);

    await new SavedMcpSessions(sessionsFolder, () => savedAt + SAVED_MCP_SESSION_LIFETIME_MS + 1).removeExpired();

    expect(await fs.readdir(sessionsFolder)).toEqual(['00000000-0000-4000-8000-000000000004.json']);
  });

  it('treats a session id it did not hand out as unknown', async () => {
    for (const sessionId of ['../outside', 'not-a-session', '00000000-0000-4000-8000-000000000005']) {
      expect((await postRaw(sessionId, { method: 'tools/list' })).status).toBe(404);
    }
  });

  it('reports an unreadable saved session by its code', async () => {
    const sessionId = '00000000-0000-4000-8000-000000000002';
    await fs.mkdir(sessionsFolder, { recursive: true });
    await fs.writeFile(path.join(sessionsFolder, `${sessionId}.json`), '{"sessionId":');
    const response = await fetch(mcp.url, {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'Mcp-Session-Id': sessionId },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: 'SANDBOX_MCP_SESSION_RECORD_INVALID' } });
  });
});

describe('MCP activity', () => {
  it('G7: marks panel resource reads as background and leaves tool calls as activity', async () => {
    const { client, transport } = await connect('codex-mcp-client');
    const [resource] = (await client.listResources()).resources;

    const read = await postRaw(transport.sessionId!, { method: 'resources/read', params: { uri: resource!.uri } });
    const call = await postRaw(transport.sessionId!, { method: 'tools/call', params: { name: CAPABILITIES_TOOL, arguments: {} } });

    expect(read.status).toBe(200);
    expect(read.headers.get('X-Renku-Activity')).toBe('background');
    expect(call.status).toBe(200);
    expect(call.headers.get('X-Renku-Activity')).toBeNull();
  });

  it.each([
    [{ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://renku/review' } }, true],
    [[{ jsonrpc: '2.0', id: 1, method: 'resources/read' }, { jsonrpc: '2.0', id: 2, method: 'resources/read' }], true],
    [[{ jsonrpc: '2.0', id: 1, method: 'resources/read' }, { jsonrpc: '2.0', id: 2, method: 'tools/call' }], false],
    [{ jsonrpc: '2.0', id: 1, method: 'tools/call' }, false],
    [{ jsonrpc: '2.0', id: 1, method: 'resources/list' }, false],
    [[], false],
    [undefined, false],
  ])('classifies %j as background: %s', (body, background) => {
    expect(isBackgroundMcpRequest('POST', body)).toBe(background);
  });

  it('G7: classifies the client\'s standing GET stream as background', () => {
    expect(isBackgroundMcpRequest('GET', undefined)).toBe(true);
  });
});
