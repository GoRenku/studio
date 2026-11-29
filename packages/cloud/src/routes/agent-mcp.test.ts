import { describe, expect, it, vi, type MockInstance } from 'vitest';
import { pluginUpdateNoticeText, renkuCloudMcpInstructions } from '../agent-tools/mcp-server-info.js';
import { pluginReleases, type PluginReleases } from '../agent-tools/plugin-release.js';
import { panelCatalog } from '../panels/panel-catalog.js';
import type { BundledProductFiles } from '../product-files/bundled-product-file-source.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import { openTestCloud } from '../testing/test-cloud.js';

// The skills ship with whatever releases studio-skills last made; these tests
// fix them, so a plugin between the required and the latest release exists.
vi.mock('../../generated/product-files.js', async (importOriginal) => {
  const shipped = (await importOriginal<{ default: BundledProductFiles }>()).default;
  const release = { ...JSON.parse(shipped.skills['SKILLS_RELEASE.json']!) as Record<string, unknown>, latestRelease: 'v0.7.0', requiredRelease: 'v0.6.0' };
  return { default: { ...shipped, skills: { ...shipped.skills, 'SKILLS_RELEASE.json': `${JSON.stringify(release, null, 2)}\n` } } };
});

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

  it('tells a connecting AI app that the person\'s projects live in Renku Cloud and which tools move files', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const instructions = agent.client.getInstructions() ?? '';
    for (const tool of ['renku_command', 'renku_upload', 'renku_download']) expect(instructions).toContain(tool);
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
    const token = await cloud.agentToken();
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
    const token = await cloud.agentToken();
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

describe('/mcp and the person\'s Renku plugin', () => {
  async function bundledReleases(): Promise<PluginReleases> {
    const releases = await pluginReleases(BUNDLED_PRODUCT_FILES);
    expect(releases, 'the bundled studio-skills commit has a release tag merged into it').not.toBeNull();
    return releases!;
  }

  function sessionLines(log: MockInstance<typeof console.log>): unknown[] {
    return log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('renku-cloud-plugin-session')).map((line) => JSON.parse(line) as unknown);
  }

  it('tells an AI app whose plugin is older than the latest release that a newer one is out, with that app\'s own update steps', async () => {
    const releases = await bundledReleases();
    const cloud = await openTestCloud();
    const notice = { kind: 'available' as const, installed: '0.6.5', latest: releases.latest };
    const codex = await cloud.connect('codex-mcp-client', {}, { pluginVersion: '0.6.5' });
    expect(codex.client.getInstructions()).toBe(renkuCloudMcpInstructions(notice, 'codex'));
    const claude = await cloud.connect('claude-code', {}, { pluginVersion: '0.6.5' });
    expect(claude.client.getInstructions()).toBe(renkuCloudMcpInstructions(notice, 'other'));
    expect(pluginUpdateNoticeText(notice, 'codex').length).toBeLessThanOrEqual(512);
  });

  it('says nothing about a plugin at the latest release', async () => {
    const releases = await bundledReleases();
    const cloud = await openTestCloud();
    const agent = await cloud.connect('claude-code', {}, { pluginVersion: releases.latest });
    expect(agent.client.getInstructions()).toBe(renkuCloudMcpInstructions(null, 'other'));
  });

  it('gives the conditional sentence when no version arrives, or one it cannot read, and logs the unreadable one', async () => {
    const releases = await bundledReleases();
    const cloud = await openTestCloud();
    const unreported = { kind: 'unreported' as const, latest: releases.latest, required: releases.required };
    expect((await cloud.connect('codex-mcp-client')).client.getInstructions()).toBe(renkuCloudMcpInstructions(unreported, 'codex'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const agent = await cloud.connect('claude-code', {}, { pluginVersion: 'v0.5' });
      expect(agent.client.getInstructions()).toBe(renkuCloudMcpInstructions(unreported, 'other'));
      expect(warn.mock.calls.map(([line]) => String(line)).some((line) => line.includes('CLOUD_PLUGIN_VERSION_UNREADABLE'))).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  it('writes one log line when a session opens and none for its later requests, which keep working and carry no update field', async () => {
    await bundledReleases();
    const cloud = await openTestCloud();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const agent = await cloud.connect('codex-mcp-client', {}, { pluginVersion: '0.6.5' });
      expect(sessionLines(log)).toEqual([{ event: 'renku-cloud-plugin-session', pluginVersion: '0.6.5', aiApp: 'codex', notice: 'available' }]);
      await agent.client.listTools();
      const answer = await agent.call('renku_command', { commands: [{ args: ['about', '--json'] }] });
      expect(answer).toHaveProperty('results');
      expect(answer).not.toHaveProperty('pluginUpdate');
      expect(sessionLines(log)).toHaveLength(1);
    } finally {
      log.mockRestore();
    }
  });
});
