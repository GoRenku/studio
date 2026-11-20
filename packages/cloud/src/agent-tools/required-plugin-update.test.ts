import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { openTestCloud } from '../testing/test-cloud.js';
import { createAgentToolServer } from './agent-tool-server.js';
import { pluginUpdateNoticeText, renkuCloudMcpInstructions } from './mcp-server-info.js';
import type { PluginSession } from './plugin-release.js';

/** An AI app connected straight to one request's agent tool server, with the plugin session given. */
async function connectWith(session: PluginSession, clientName: string): Promise<Client> {
  const cloud = await openTestCloud();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createAgentToolServer(cloud.env, cloud.accountId, session).connect(serverTransport);
  const client = new Client({ name: clientName, version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

describe('a Renku Cloud plugin older than the required release', () => {
  const notice = { kind: 'required' as const, installed: '0.5.3', required: '0.6.0', latest: '0.7.0' };

  it('opens the session with the strong notice, and every command result carries it while the commands still run', async () => {
    const client = await connectWith({ pluginVersion: '0.5.3', aiApp: 'codex', notice }, 'codex-mcp-client');
    expect(client.getInstructions()).toBe(renkuCloudMcpInstructions(notice, 'codex'));
    const answer = (await client.callTool({ name: 'renku_command', arguments: { commands: [{ args: ['about', '--json'] }] } })).structuredContent as Record<string, unknown>;
    expect(answer).toMatchObject({
      status: 'completed',
      results: [expect.objectContaining({ exitCode: 0 })],
      pluginUpdate: { ...notice, notice: pluginUpdateNoticeText(notice, 'codex') },
    });
  });

  it('carries no update field on command results for a newer plugin that is not required', async () => {
    const client = await connectWith({ pluginVersion: '0.6.1', aiApp: 'other', notice: { kind: 'available', installed: '0.6.1', latest: '0.7.0' } }, 'claude-code');
    const answer = (await client.callTool({ name: 'renku_command', arguments: { commands: [{ args: ['about', '--json'] }] } })).structuredContent as Record<string, unknown>;
    expect(answer).not.toHaveProperty('pluginUpdate');
  });
});
