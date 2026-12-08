import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installCodexPlugin, refreshCodexPermissions } from '../../distribution/install-codex-plugin.mjs';
import { EARLIER_PLUGIN_REPOSITORY } from '../../distribution/earlier-plugin-source.mjs';

function fixture({ existing, enabled = true, failure, unavailable = false, verified = true, connections } = {}) {
  const calls = [];
  const switched = [];
  const records = [];
  const messages = [];
  const plugin = { pluginId: 'renku@renku', installed: true, enabled };
  let lists = 0;
  const run = (args) => {
    calls.push(args);
    if (unavailable) throw Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' });
    if (failure && args[0] === failure.command) throw new Error(failure.message);
    if (args[0] === 'list') {
      lists += 1;
      if (lists > 1 && verified) return { installed: [plugin] };
      return { installed: enabled ? [] : [plugin] };
    }
    if (args[1] === 'list') return { marketplaces: existing ? [{ name: 'renku', marketplaceSource: existing }] : [] };
    return {};
  };
  const setUpConnections = connections ?? (async () => { switched.push(calls.length); return []; });
  return { calls, records, messages, switched, options: { run, setUpConnections, record: async (value) => records.push(value), report: (message) => messages.push(message) } };
}

test('installs through the public commands and records only verified success', async () => {
  const setup = fixture();
  assert.equal(await installCodexPlugin(setup.options), true);
  assert.deepEqual(setup.records, [false, true]);
  assert.deepEqual(setup.calls.slice(2), [
    ['marketplace', 'add', 'GoRenku/renku-plugin', '--json'],
    ['marketplace', 'upgrade', 'renku', '--json'], ['add', 'renku@renku', '--json'], ['list', '--json'],
  ]);
  assert.deepEqual(setup.switched, [setup.calls.length], 'the connections are switched after the verified install');
});

test('a failed connection switch records false and says so', async () => {
  const setup = fixture({ connections: async () => { throw new Error('INSTALL012 Codex config/value/write: Write denied'); } });
  assert.equal(await installCodexPlugin(setup.options), false);
  assert.deepEqual(setup.records, [false]);
  assert.match(setup.messages[0], /INSTALL014 Renku's Codex connections were not switched: INSTALL012/);
});

test('updates the existing official marketplace and leaves its source as it is', async () => {
  const setup = fixture({ existing: { sourceType: 'git', source: 'https://github.com/GoRenku/renku-plugin.git' } });
  assert.equal(await installCodexPlugin(setup.options), true);
  assert.ok(!setup.calls.some((args) => args[1] === 'remove'));
  assert.ok(!setup.messages.some((message) => /Moved/.test(message)));
});

test('moves the earlier source: removes it, then adds the published one, and says so once', async () => {
  const setup = fixture({ existing: { sourceType: 'git', source: EARLIER_PLUGIN_REPOSITORY } });
  assert.equal(await installCodexPlugin(setup.options), true);
  assert.deepEqual(setup.calls.slice(2), [
    ['marketplace', 'remove', 'renku', '--json'], ['marketplace', 'add', 'GoRenku/renku-plugin', '--json'],
    ['marketplace', 'upgrade', 'renku', '--json'], ['add', 'renku@renku', '--json'], ['list', '--json'],
  ]);
  assert.deepEqual(setup.records, [false, true]);
  assert.equal(setup.messages.filter((message) => message === 'Moved Renku\'s plugin to its new source.').length, 1);
});

for (const options of [
  { unavailable: true },
  { failure: { command: 'list', message: "unrecognized subcommand 'plugin'" } },
  { failure: { command: 'add', message: 'Network unavailable' } },
  { verified: false },
  { enabled: false },
  { existing: { sourceType: 'local', source: '/custom/plugin' } },
  { existing: { sourceType: 'git', source: 'https://github.com/someone/else.git' } },
  { existing: { sourceType: 'local', source: EARLIER_PLUGIN_REPOSITORY } },
]) {
  test(`records false and reports ${JSON.stringify(options)}`, async () => {
    const setup = fixture(options);
    assert.equal(await installCodexPlugin(setup.options), false);
    assert.deepEqual(setup.records, [false]);
    assert.equal(setup.messages.length, 1);
    if (options.enabled === false || options.existing) assert.ok(!setup.calls.some((args) => args[0] === 'add' || args[1] === 'remove'));
    if (options.existing) assert.match(setup.messages[0], /INSTALL011 The Renku marketplace uses a different source/);
  });
}

test('does not hide a core installation-state write failure', async () => {
  await assert.rejects(installCodexPlugin({ ...fixture().options, record: async () => {
    throw Object.assign(new Error('Cannot write installation state'), { code: 'CONFIG017' });
  } }), { code: 'CONFIG017' });
});

test('the packaged script runs from a resolved temporary path and delegates state to core', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'renku-plugin-entry-'));
  const distribution = path.join(root, 'distribution');
  const core = path.join(root, 'app/node_modules/@gorenku/studio-core/dist/server');
  const commands = path.join(root, 'commands');
  mkdirSync(distribution);
  mkdirSync(core, { recursive: true });
  mkdirSync(commands);
  writeFileSync(path.join(root, 'app/package.json'), '{"type":"module"}');
  writeFileSync(path.join(core, 'index.js'), `
import { writeFileSync } from 'node:fs';
export async function recordCodexPluginInstallation(installed) {
  writeFileSync(process.env.TEST_PLUGIN_STATE, JSON.stringify({ codexPluginInstalled: installed }));
}
`);
  const windows = process.platform === 'win32';
  writeFileSync(path.join(commands, windows ? 'codex.cmd' : 'codex'), windows
    ? '@echo off\nfor %%a in (%*) do if "%%a"=="--help" (echo --json --ref & exit /b 0)\necho Network unavailable 1>&2\nexit /b 1\n'
    : '#!/bin/sh\nfor arg in "$@"; do if [ "$arg" = --help ]; then echo "--json --ref"; exit 0; fi; done\necho "Network unavailable" >&2\nexit 1\n', { mode: 0o755 });
  const script = path.join(distribution, 'install-codex-plugin.mjs');
  copyFileSync(new URL('../../distribution/install-codex-plugin.mjs', import.meta.url), script);
  for (const file of ['codex-cli.mjs', 'codex-app-server.mjs', 'codex-plugin-connections.mjs', 'earlier-plugin-source.mjs']) {
    copyFileSync(new URL(`../../distribution/${file}`, import.meta.url), path.join(distribution, file));
  }
  const state = path.join(root, 'recorded.json');
  const codexHome = path.join(root, 'codex-profile');
  mkdirSync(codexHome);
  const env = { ...process.env, TEST_PLUGIN_STATE: state, CODEX_HOME: codexHome };
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = `${commands}${path.delimiter}${env[pathKey] || ''}`;
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8', env,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(state, 'utf8')), { codexPluginInstalled: false });
  assert.match(result.stdout, /Network unavailable/);
});

test('refreshes Renku Codex permissions, hints when missing and never fails installation', async () => {
  const messages = [];
  const report = (message) => messages.push(message);
  const configured = async () => ({ status: 'configured', storageRoot: '/Users/ana/Movies/Renku' });
  const refreshed = [];
  await refreshCodexPermissions({ readSetup: configured, refresh: async (input) => { refreshed.push(input); return { state: 'current' }; }, report });
  assert.deepEqual(refreshed, [{ projectLibrary: '/Users/ana/Movies/Renku' }]);
  assert.deepEqual(messages, []);
  await refreshCodexPermissions({ readSetup: configured, refresh: async () => ({ state: 'missing' }), report });
  assert.equal(messages.at(-1), 'To let Codex run Renku in /Users/ana/Movies/Renku without approval prompts, run: renku codex permissions set');
  await refreshCodexPermissions({ readSetup: configured, refresh: async () => ({ state: 'foreign', path: '/Users/ana/Movies/Renku/.codex/config.toml' }), report });
  assert.equal(messages.at(-1), 'Left your own Codex settings in /Users/ana/Movies/Renku/.codex/config.toml unchanged.');
  await refreshCodexPermissions({ readSetup: configured, refresh: async () => { throw new Error('disk full'); }, report });
  assert.equal(messages.at(-1), 'Renku Codex permissions were not refreshed: disk full');
  const before = messages.length;
  await refreshCodexPermissions({ readSetup: async () => ({ status: 'setupRequired' }), refresh: async () => { throw new Error('not called'); }, report });
  assert.equal(messages.length, before);
});
