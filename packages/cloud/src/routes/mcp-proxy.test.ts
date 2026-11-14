import { describe, expect, it, vi } from 'vitest';
import { routeAgentRequest } from './mcp-proxy.js';

vi.mock('../accounts/agent-tokens.js', () => ({ verifyAgentToken: vi.fn(async () => ({ workosUserId: 'user-a' })) }));
vi.mock('../accounts/accounts.js', () => ({ resolveAccount: vi.fn(async () => ({ accountId: 'acct-a' })) }));

/** A sandbox namespace that records how each request was forwarded and the body it received. */
function sandboxEnv() {
  const forwarded: { accountId: string; port: string; policy: string; body: string }[] = [];
  const env = {
    RENKU_SANDBOX: {
      getByName: (accountId: string) => ({
        forward: async (port: string, request: Request, policy: string) => {
          forwarded.push({ accountId, port, policy, body: await request.text() });
          return new Response(null, { status: 202 });
        },
      }),
    },
  } as unknown as Env;
  return { env, forwarded };
}

function mcpRequest(body: string, method = 'POST'): Request {
  return new Request('https://renku.example/mcp', { method, body: method === 'POST' ? body : undefined, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token' } });
}

const read = (id: number) => ({ jsonrpc: '2.0', id, method: 'resources/read', params: { uri: 'ui://renku/panel' } });
const call = { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'renku_command', arguments: {} } };

describe('agent requests to the sandbox', () => {
  it('G7: forwards panel polls only while the sandbox is awake, and wakes it for the agent\'s other requests', async () => {
    const { env, forwarded } = sandboxEnv();
    const bodies = {
      poll: JSON.stringify(read(1)),
      pollBatch: JSON.stringify([read(2), read(3)]),
      toolCall: JSON.stringify(call),
      mixedBatch: JSON.stringify([read(4), call]),
      emptyBatch: '[]',
      notJson: '{"jsonrpc": "2.0", "method": "resources/re',
    };

    for (const body of Object.values(bodies)) {
      expect((await routeAgentRequest(mcpRequest(body), env)).status).toBe(202);
    }
    await routeAgentRequest(mcpRequest('', 'GET'), env);
    await routeAgentRequest(mcpRequest('', 'DELETE'), env);

    expect(forwarded.map(({ policy }) => policy)).toEqual(['only-if-awake', 'only-if-awake', 'wake', 'wake', 'wake', 'wake', 'only-if-awake', 'only-if-awake']);
    expect(forwarded.slice(0, 6).map(({ body }) => body)).toEqual(Object.values(bodies));
    expect(new Set(forwarded.map(({ accountId, port }) => `${accountId}:${port}`))).toEqual(new Set(['acct-a:mcp']));
  });
});
