import { describe, expect, it } from 'vitest';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { McpSessions, SAVED_MCP_SESSION_LIFETIME_MS } from './mcp-sessions.js';

const initialize = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '1.0.0' } };

describe('the account\'s saved MCP sessions', () => {
  it('keeps a session\'s initialize for seven days, then forgets it', () => {
    let now = Date.parse('2026-11-01T09:00:00.000Z');
    const sessions = new McpSessions({ storage: sqliteDurableStorage(), now: () => now });
    sessions.save('00000000-0000-4000-8000-000000000001', initialize);
    now += SAVED_MCP_SESSION_LIFETIME_MS - 1;
    expect(sessions.read('00000000-0000-4000-8000-000000000001')).toEqual(initialize);
    now += 2;
    expect(sessions.read('00000000-0000-4000-8000-000000000001')).toBeNull();
  });

  it('forgets a session its client ended, and removes expired ones when it saves a new one', () => {
    let now = Date.parse('2026-11-01T09:00:00.000Z');
    const storage = sqliteDurableStorage();
    const sessions = new McpSessions({ storage, now: () => now });
    sessions.save('00000000-0000-4000-8000-000000000002', initialize);
    sessions.save('00000000-0000-4000-8000-000000000003', initialize);
    sessions.forget('00000000-0000-4000-8000-000000000003');
    expect(sessions.read('00000000-0000-4000-8000-000000000003')).toBeNull();
    now += SAVED_MCP_SESSION_LIFETIME_MS + 1;
    sessions.save('00000000-0000-4000-8000-000000000004', initialize);
    expect(storage.sql.exec('SELECT session_id FROM mcp_session').toArray()).toEqual([{ session_id: '00000000-0000-4000-8000-000000000004' }]);
  });
});
