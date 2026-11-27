import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRenkuCloudConnection } from '../../distribution/renku-cloud-connection.mjs';

function apps({ codex = true, claude = '/bin/claude', failing } = {}) {
  const events = [];
  const messages = [];
  const server = {
    request: async (method, params) => { events.push(`switch ${params.keyPath} ${params.value}`); return { status: 'ok' }; },
    close: async () => {},
  };
  return {
    events,
    messages,
    options: {
      env: {},
      report: (message) => messages.push(message),
      execute: (executable, args, options) => {
        events.push(`${executable} ${args.join(' ')}${options.stdio === 'inherit' ? '' : ' (hidden)'}`);
        return { status: failing === executable ? 1 : 0 };
      },
      createCodex: () => {
        if (!codex) throw Object.assign(new Error('No compatible Codex CLI was found.'), { code: 'ENOENT' });
        return { command: (args) => ({ executable: '/bin/codex', args }) };
      },
      openAppServer: async () => server,
      findClaude: () => claude,
    },
  };
}

test('connect switches Renku Cloud on in Codex before its sign-in, then signs in Claude Code, in the open', async () => {
  const setup = apps();
  await changeRenkuCloudConnection('connect', setup.options);
  assert.deepEqual(setup.events, [
    'switch plugins.renku@renku.mcp_servers.renku-cloud.enabled true',
    '/bin/codex mcp login renku-cloud',
    '/bin/claude mcp login plugin:renku:renku-cloud',
  ]);
  assert.equal(setup.messages.length, 2);
});

test('disconnect signs out first, then switches Renku Cloud off in Codex', async () => {
  const setup = apps();
  await changeRenkuCloudConnection('disconnect', setup.options);
  assert.deepEqual(setup.events, [
    '/bin/codex mcp logout renku-cloud',
    'switch plugins.renku@renku.mcp_servers.renku-cloud.enabled false',
    '/bin/claude mcp logout plugin:renku:renku-cloud',
  ]);
});

test('an app that is not on this computer is skipped with a line', async () => {
  const setup = apps({ codex: false, claude: null });
  await changeRenkuCloudConnection('connect', setup.options);
  assert.deepEqual(setup.events, []);
  assert.deepEqual(setup.messages, ['Codex was not found on this computer; skipped.', 'Claude Code was not found on this computer; skipped.']);
});

test('a sign-in that does not complete fails with INSTALL015 and stops there', async () => {
  const setup = apps({ failing: '/bin/codex' });
  await assert.rejects(changeRenkuCloudConnection('connect', setup.options), /INSTALL015 codex mcp login renku-cloud did not complete \(exit 1\)/);
  assert.ok(!setup.events.some((event) => event.startsWith('/bin/claude')));
});

test('an unknown action is refused', async () => {
  await assert.rejects(changeRenkuCloudConnection('toggle', apps().options), /INSTALL015 Usage/);
});
