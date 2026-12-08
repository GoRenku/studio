import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepareClaudeMarketplaceCheckout } from '../../distribution/claude/checkout.mjs';
import { buildClaudePluginFolder, readClaudePluginFolderCloudConnection } from '../../distribution/claude/plugin-folder.mjs';
import { changeRenkuCloudConnection } from '../../distribution/renku-cloud-connection.mjs';
import { claudeMarketplaceFixture, earlierClaudeClone } from './fixtures/claude-marketplace.mjs';

/** An install folder with Renku's Claude plugin folder built, Renku Cloud in or out. */
function installedFolder(cloudConnection) {
  const fixture = claudeMarketplaceFixture();
  const checkout = prepareClaudeMarketplaceCheckout(fixture.checkout, { repository: fixture.repository });
  buildClaudePluginFolder({ checkout, folder: fixture.folder, cloudConnection });
  return { installRoot: fixture.installation, folder: fixture.folder };
}

function apps({ codex = true, claude = '/bin/claude', failing, installRoot = mkdtempSync(path.join(os.tmpdir(), 'renku-install-')), folder } = {}) {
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
      env: { RENKU_INSTALL_ROOT: installRoot },
      report: (message) => messages.push(message),
      execute: (executable, args, options) => {
        if (folder && executable === '/bin/claude') events.push(`folder ${readClaudePluginFolderCloudConnection(folder) ? 'in' : 'out'}`);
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

test('connect puts Renku Cloud into Renku\'s Claude plugin folder before the sign-in', async () => {
  const installed = installedFolder(false);
  const setup = apps({ codex: false, ...installed });
  await changeRenkuCloudConnection('connect', setup.options);
  assert.deepEqual(setup.events, ['folder in', '/bin/claude mcp login plugin:renku:renku-cloud']);
  assert.equal(readClaudePluginFolderCloudConnection(installed.folder), true);
});

test('disconnect signs out while Claude still has the connection, then takes it out of the folder', async () => {
  const installed = installedFolder(true);
  const setup = apps({ codex: false, ...installed });
  await changeRenkuCloudConnection('disconnect', setup.options);
  assert.deepEqual(setup.events, ['folder in', '/bin/claude mcp logout plugin:renku:renku-cloud']);
  assert.equal(readClaudePluginFolderCloudConnection(installed.folder), false);
});

test('disconnect with Renku Cloud already out of the folder has nothing to sign out of in Claude', async () => {
  const installed = installedFolder(false);
  const setup = apps({ codex: false, ...installed });
  await changeRenkuCloudConnection('disconnect', setup.options);
  assert.deepEqual(setup.events, []);
  assert.equal(setup.messages.at(-1), 'Claude Code: Renku Cloud was not on; nothing to sign out of.');
});

test('a sign-out that does not complete keeps the connection in the folder', async () => {
  const installed = installedFolder(true);
  const setup = apps({ codex: false, failing: '/bin/claude', ...installed });
  await assert.rejects(changeRenkuCloudConnection('disconnect', setup.options), /INSTALL015 claude mcp logout plugin:renku:renku-cloud did not complete/);
  assert.equal(readClaudePluginFolderCloudConnection(installed.folder), true);
});

test('a v0.1.37 clone not yet moved leaves the sign-out to Claude, as before', async () => {
  const fixture = claudeMarketplaceFixture();
  earlierClaudeClone(fixture.root, fixture.folder);
  const setup = apps({ codex: false, installRoot: fixture.installation });
  await changeRenkuCloudConnection('disconnect', setup.options);
  assert.deepEqual(setup.events, ['/bin/claude mcp logout plugin:renku:renku-cloud']);
});

test('without RENKU_INSTALL_ROOT nothing runs', async () => {
  const setup = apps();
  setup.options.env = {};
  await assert.rejects(changeRenkuCloudConnection('connect', setup.options), /INSTALL015 RENKU_INSTALL_ROOT must name Renku's install folder/);
  assert.deepEqual(setup.events, []);
});
