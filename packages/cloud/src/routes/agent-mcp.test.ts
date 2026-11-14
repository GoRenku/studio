import { describe, expect, it } from 'vitest';
import { panelCatalog } from '../panels/panel-catalog.js';
import { openTestCloud } from '../testing/test-cloud.js';

const TOOLS = ['renku_command', 'renku_download', 'renku_guide', 'renku_upload', 'renku_view'];

describe('/mcp', () => {
  it('lists the five agent tools and the Codex panels to a signed-in AI app, and refuses a request without a token with the sign-in challenge', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const catalog = await panelCatalog();
    const listed = (await agent.client.listTools()).tools;
    expect(listed.slice(0, TOOLS.length).map((tool) => tool.name).sort()).toEqual(TOOLS);
    expect(listed.slice(TOOLS.length)).toEqual(catalog.tools);
    expect(listed.find((tool) => tool.name === 'image.edit.target.choose')?._meta?.ui).toMatchObject({ resourceUri: 'ui://renku/image-edit/target-chooser' });
    expect(agent.client.getServerCapabilities()?.resources).toBeDefined();
    expect((await agent.client.listResources()).resources.map((resource) => resource.uri)).toContain('ui://renku/image-edit/target-chooser');
    expect((await agent.client.listResourceTemplates()).resourceTemplates).toEqual(catalog.resourceTemplates);
    const unsigned = await cloud.fetch('/mcp', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    expect(unsigned.status).toBe(401);
    expect(unsigned.headers.get('WWW-Authenticate')).toContain('resource_metadata="https://renku-cloud.test/.well-known/oauth-protected-resource"');
  });

  it('G6: rebuilds each request of a session from the initialize saved with the account, so the client stays known', async () => {
    const cloud = await openTestCloud();
    const codex = await cloud.connect('codex-mcp-client');
    const sessionId = codex.transport.sessionId!;
    // Every call is answered on a new transport; the session id and the client survive.
    await codex.client.listTools();
    await codex.call('renku_guide', {});
    expect(codex.transport.sessionId).toBe(sessionId);
    const saved = await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).readMcpSession(sessionId);
    expect(saved).toMatchObject({ ok: true, value: { clientInfo: { name: 'codex-mcp-client' } } });
  });

  it('refuses an unsupported protocol version on the panel messages it answers or forwards itself, as its transport does on its own', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect('codex-mcp-client');
    const { token } = await import('../accounts/agent-tokens.js').then(async ({ createOperatorAgentToken }) => await createOperatorAgentToken(cloud.env, { accountId: cloud.accountId, workosUserId: 'user_test_director', email: 'director@example.test' }, 'https://renku-cloud.test/mcp'));
    const post = (version: string, message: Record<string, unknown>) => cloud.fetch('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'Mcp-Session-Id': agent.transport.sessionId!, 'Mcp-Protocol-Version': version },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...message }),
    });
    const messages = [
      { method: 'tools/list' },
      { method: 'resources/list' },
      { method: 'resources/templates/list' },
      { method: 'resources/read', params: { uri: 'ui://renku/image-edit/target-chooser' } },
      { method: 'tools/call', params: { name: 'image.edit.target.consume', arguments: { chooserId: 'never-opened' } } },
    ];
    for (const message of messages) {
      const refused = await post('1999-01-01', message);
      expect(refused.status, message.method).toBe(400);
      expect(await refused.json(), message.method).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32000, message: expect.stringContaining('Unsupported protocol version: 1999-01-01') } });
    }
    expect((await post('2025-06-18', messages[1]!)).status).toBe(200);
  });

  it('forgets a session its client ended, treats an id it did not hand out as unknown, and offers no standing stream', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const sessionId = agent.transport.sessionId!;
    const { token } = await import('../accounts/agent-tokens.js').then(async ({ createOperatorAgentToken }) => await createOperatorAgentToken(cloud.env, { accountId: cloud.accountId, workosUserId: 'user_test_director', email: 'director@example.test' }, 'https://renku-cloud.test/mcp'));
    const post = (id: string) => cloud.fetch('/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', 'Mcp-Session-Id': id, 'Mcp-Protocol-Version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect((await post(sessionId)).status).toBe(200);
    await agent.transport.terminateSession();
    expect((await post(sessionId)).status).toBe(404);
    for (const unknown of ['../outside', 'not-a-session', '00000000-0000-4000-8000-000000000005']) {
      expect((await post(unknown)).status).toBe(404);
    }
    expect((await cloud.fetch('/mcp', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(405);
  });
});
