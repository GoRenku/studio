import assert from 'node:assert/strict';
import test from 'node:test';
import {
  connectionKeyPath,
  hasRenkuCloudSignIn,
  readConnectionSwitches,
  setUpCodexConnections,
  setupConnectionWrites,
} from '../../distribution/codex-plugin-connections.mjs';

const unset = { renku: null, 'renku-cloud': null };

test('setup switches the local connection on and Renku Cloud off on a computer never signed in to it', () => {
  assert.deepEqual(setupConnectionWrites(unset, { cloudSignedIn: false }), [
    { connection: 'renku', enabled: true },
    { connection: 'renku-cloud', enabled: false },
  ]);
});

test('setup leaves Renku Cloud on when Codex already holds its sign-in', () => {
  assert.deepEqual(setupConnectionWrites(unset, { cloudSignedIn: true }), [{ connection: 'renku', enabled: true }]);
});

test('setup never changes a switch that is already set', () => {
  assert.deepEqual(setupConnectionWrites({ renku: false, 'renku-cloud': true }, { cloudSignedIn: false }), []);
});

test('switches are read from the Renku plugin in Codex\'s settings only', () => {
  assert.deepEqual(readConnectionSwitches({}), unset);
  assert.deepEqual(readConnectionSwitches({ plugins: {
    'renku@renku': { enabled: true, mcp_servers: { renku: { enabled: true }, 'renku-cloud': { enabled: false } } },
    'renku@renku-dev': { mcp_servers: { renku: { enabled: false } } },
  } }), { renku: true, 'renku-cloud': false });
  assert.equal(connectionKeyPath('renku-cloud'), 'plugins.renku@renku.mcp_servers.renku-cloud.enabled');
});

test('a saved OAuth or token sign-in counts; not logged in and unknown do not', () => {
  assert.equal(hasRenkuCloudSignIn([{ name: 'renku-cloud', auth_status: 'o_auth' }]), true);
  assert.equal(hasRenkuCloudSignIn([{ name: 'renku-cloud', auth_status: 'bearer_token' }]), true);
  assert.equal(hasRenkuCloudSignIn([{ name: 'renku-cloud', auth_status: 'not_logged_in' }]), false);
  assert.equal(hasRenkuCloudSignIn([{ name: 'renku-cloud', auth_status: 'unknown' }]), false);
  assert.equal(hasRenkuCloudSignIn([{ name: 'posthog', auth_status: 'o_auth' }]), false);
});

test('setup writes through Codex\'s settings request and closes the app-server', async () => {
  const requests = [];
  let closed = false;
  const server = {
    request: async (method, params) => {
      requests.push([method, params]);
      return method === 'config/read' ? { config: { plugins: { 'renku@renku': { enabled: true } } } } : { status: 'ok' };
    },
    close: async () => { closed = true; },
  };
  const writes = await setUpCodexConnections({ openAppServer: async () => server, listMcpServers: () => [{ name: 'renku-cloud', auth_status: 'not_logged_in' }] });
  assert.equal(writes.length, 2);
  assert.deepEqual(requests, [
    ['config/read', { includeLayers: false }],
    ['config/value/write', { keyPath: 'plugins.renku@renku.mcp_servers.renku.enabled', value: true, mergeStrategy: 'replace' }],
    ['config/value/write', { keyPath: 'plugins.renku@renku.mcp_servers.renku-cloud.enabled', value: false, mergeStrategy: 'replace' }],
  ]);
  assert.equal(closed, true);
});
