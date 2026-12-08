import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findClaudeCli } from '../../distribution/claude/discovery.mjs';
import { installClaudePlugin } from '../../distribution/claude/plugin.mjs';
import { claudeCommand } from '../../distribution/claude/command.mjs';
import { prepareClaudeMarketplaceCheckout } from '../../distribution/claude/checkout.mjs';
import { buildClaudePluginFolder } from '../../distribution/claude/plugin-folder.mjs';
import { claudeMarketplaceFixture } from './fixtures/claude-marketplace.mjs';

test('script entrypoint reports Desktop absence through a linked installation path', () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'renku-claude-entry-')));
  const release = path.join(root, 'release');
  mkdirSync(release);
  copyFileSync(new URL('../../distribution/claude/plugin.mjs', import.meta.url), path.join(release, 'plugin.mjs'));
  copyFileSync(new URL('../../distribution/claude/command.mjs', import.meta.url), path.join(release, 'command.mjs'));
  writeFileSync(path.join(release, 'discovery.mjs'), 'export function findClaudeCli() { return null; }\n');
  writeFileSync(path.join(release, 'checkout.mjs'), 'export function prepareClaudeMarketplaceCheckout() { throw new Error("Unexpected checkout"); }\nexport function claudePluginSourcePath() { throw new Error("Unexpected checkout"); }\n');
  writeFileSync(path.join(release, 'plugin-folder.mjs'), 'export const CLAUDE_RENKU_CLOUD_CONNECTION = "plugin:renku:renku-cloud";\nexport function buildClaudePluginFolder() { throw new Error("Unexpected folder"); }\nexport function readClaudePluginFolderCloudConnection() { throw new Error("Unexpected folder"); }\n');
  const current = path.join(root, 'current');
  symlinkSync(release, current, process.platform === 'win32' ? 'junction' : 'dir');
  for (const directory of [release, current]) {
    const result = spawnSync(process.execPath, [path.join(directory, 'plugin.mjs')], { encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 2, `${directory}: ${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /Checking for Claude Code or Claude Desktop/);
    assert.match(result.stdout, /were not detected/);
  }
});

function discoveryFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'renku-claude-'));
  const apps = path.join(root, 'Üser Applications');
  const cacheRoot = path.join(root, 'Code cache');
  mkdirSync(path.join(apps, 'Renamed Claude.app'), { recursive: true });
  const calls = [];
  const options = {
    platform: 'darwin', home: root, env: { PATH: '' }, applicationDirectories: [apps], cacheRoot,
    execute(executable, args) {
      calls.push([executable, ...args]);
      return { status: 0, stdout: executable === '/usr/bin/plutil' ? 'com.anthropic.claudefordesktop' : args[0] === '--version' ? '2.1.289 (Claude Code)' : '--json --scope' };
    },
  };
  function cli(version, hash = 'hash') {
    const file = path.join(cacheRoot, version, hash, 'claude.app', 'Contents', 'MacOS', 'claude');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, '', { mode: 0o755 });
    return file;
  }
  return { options, cli, calls };
}

test('absent CLI and Desktop return no installation', () => {
  const { options, calls } = discoveryFixture();
  assert.equal(findClaudeCli({ ...options, applicationDirectories: [] }), null);
  assert.deepEqual(calls, []);
  assert.equal(findClaudeCli({ platform: 'linux' }), null);
});

test('Desktop without initialized Code reports an actionable failure', () => {
  assert.throws(() => findClaudeCli(discoveryFixture().options), /INSTALL013.*Open its Code tab/);
});

test('standalone Claude CLI works without Desktop and is selected once when both exist', () => {
  const { options, cli, calls } = discoveryFixture();
  const directory = path.join(options.home, '.local', 'bin');
  mkdirSync(directory, { recursive: true });
  const executable = path.join(directory, 'claude');
  writeFileSync(executable, '', { mode: 0o755 });
  options.env.PATH = process.platform === 'win32' ? '' : directory;
  assert.equal(findClaudeCli({ ...options, applicationDirectories: [] }), executable);
  cli('2.1.289');
  assert.equal(findClaudeCli(options), executable);
  assert.ok(calls.every(([file]) => file === executable));
});

test('native Claude launcher is found before a new terminal has refreshed PATH', () => {
  const { options } = discoveryFixture();
  const executable = path.join(options.home, '.local', 'bin', 'claude');
  mkdirSync(path.dirname(executable), { recursive: true });
  writeFileSync(executable, '', { mode: 0o755 });
  assert.equal(findClaudeCli({ ...options, applicationDirectories: [] }), executable);
});

test('incompatible terminal CLI reports an error or uses a compatible Desktop runtime', () => {
  const { options, cli } = discoveryFixture();
  const directory = path.join(options.home, '.local', 'bin');
  mkdirSync(directory, { recursive: true });
  const terminal = path.join(directory, 'claude');
  writeFileSync(terminal, '', { mode: 0o755 });
  options.env.PATH = process.platform === 'win32' ? '' : directory;
  const execute = (file, args) => file === terminal ? { status: 1, stderr: 'Unsupported' } : options.execute(file, args);
  assert.throws(() => findClaudeCli({ ...options, applicationDirectories: [], execute }), /INSTALL013.*Update Claude Code/);
  const desktop = cli('2.1.289');
  assert.equal(findClaudeCli({ ...options, execute }), desktop);
});

test('Windows command launchers preserve literal paths and arguments', () => {
  const env = { SystemRoot: 'C:\\Windows' };
  const command = claudeCommand("C:\\Users\\O'Brien\\claude.cmd", ['plugin', 'marketplace', 'add', 'C:\\source $literal'], { env, platform: 'win32' });
  assert.match(command.executable, /powershell\.exe$/);
  const script = Buffer.from(command.args.at(-1), 'base64').toString('utf16le');
  assert.ok(script.includes("'C:\\Users\\O''Brien\\claude.cmd'"));
  assert.ok(script.includes("'C:\\source $literal'"));
});

test('Windows standalone native CLI is found on Path without Desktop', { skip: process.platform !== 'win32' }, () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'renku-claude-terminal-'));
  const executable = path.join(home, 'claude.exe');
  writeFileSync(executable, '');
  const selected = findClaudeCli({ platform: 'win32', home, env: { Path: home }, execute(file, args) {
    assert.equal(file, executable);
    return { status: 0, stdout: args[0] === '--version' ? '2.1.289 (Claude Code)' : '--json --scope' };
  } });
  assert.equal(selected, executable);
});

test('numeric cache order and stable hash order select a compatible CLI with Unicode paths', () => {
  const { options, cli } = discoveryFixture();
  cli('2.1.9');
  cli('2.1.289', 'z');
  const selected = cli('2.1.289', 'a');
  const incompatible = cli('2.1.300');
  const execute = (file, args) => file === incompatible ? { status: 0, stdout: '2.1.300 (Claude Code)' } : options.execute(file, args);
  assert.equal(findClaudeCli({ ...options, execute }), selected);
});

test('Windows registration query is UTF-8 and preserves malformed registration as a failure', () => {
  const options = { platform: 'win32', execute(file, args) {
    assert.match(file, /powershell\.exe$/);
    assert.match(Buffer.from(args.at(-1), 'base64').toString('utf16le'), /UTF8Encoding/);
    return { status: 0, stdout: 'null' };
  } };
  assert.equal(findClaudeCli(options), null);
  assert.throws(() => findClaudeCli({ ...options, execute: () => ({ status: 0, stdout: '{}' }) }), /INSTALL013.*registration/);
});

const MCP_STATUS = {
  connected: { status: 0, stdout: 'plugin:renku:renku-cloud:\r\n  Scope: Dynamic config\r\n  Status: \u2714 Connected\r\n  Type: http\r\n' },
  'needs authentication': { status: 0, stdout: 'plugin:renku:renku-cloud:\n  Status: ! Needs authentication\n' },
  failed: { status: 0, stdout: 'plugin:renku:renku-cloud:\n  Status: \u2718 Failed to connect\n' },
  missing: { status: 1, stdout: 'No MCP server named "plugin:renku:renku-cloud". Run `claude mcp add` to add one.\n' },
};

/** The arguments of a Windows `.cmd` launch, read back from its encoded PowerShell script: `& 'launcher' 'argument' ...`. */
function launcherArguments(args) {
  const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  const launch = script.slice(script.indexOf('& '));
  return [...launch.matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1].replaceAll("''", "'")).slice(1);
}

function pluginFixture({ installed = [], marketplaces = [], mutation = { outcome: 'ok' }, verified = [{ id: 'renku@renku', scope: 'user', enabled: true, version: '0.1.0' }], failedCommand, mcpStatus = 'missing', movedFromEarlierSource = false, marketplaceDirectory = path.resolve('/temporary marketplace'), platform, executable = '/native cache/claude' } = {}) {
  const calls = [];
  const events = [];
  const reports = [];
  const builds = [];
  let lists = 0;
  const env = { CLAUDE_CONFIG_DIR: '/temporary profile', SystemRoot: 'C:\\Windows' };
  const options = {
    marketplaceDirectory, platform,
    prepare: (directory) => { events.push(['prepare', directory]); return { directory, version: '0.1.0' }; },
    build: (request) => { events.push(['build']); builds.push(request); return { directory: request.folder, movedFromEarlierSource }; },
    discover: () => executable, env, report: (message) => reports.push(message),
    execute(file, launched, settings) {
      assert.equal(settings.env, env);
      const args = platform === 'win32' ? launcherArguments(launched) : launched;
      assert.equal(file, platform === 'win32' ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' : executable);
      const call = args[0] === 'plugin' ? args.slice(1) : args;
      calls.push(call);
      events.push(call);
      if (args[1] === failedCommand) return { status: 1, stderr: 'network failure' };
      if (args[0] === 'mcp') return MCP_STATUS[mcpStatus];
      let stdout = '';
      if (args[1] === 'list') stdout = JSON.stringify(lists++ === 0 ? installed : verified);
      else if (args[1] === 'marketplace' && args[2] === 'list') stdout = JSON.stringify(marketplaces);
      else if (['install', 'update'].includes(args[1])) stdout = `Progress output\n${JSON.stringify(mutation)}\n`;
      return { status: 0, stdout };
    },
  };
  return { options, calls, events, reports, builds };
}

const publishedMarketplace = { name: 'renku', source: 'github', repo: 'GoRenku/renku-plugin' };
const folderMarketplace = { name: 'renku', source: 'directory', path: path.resolve('/temporary marketplace') };

test('absent Desktop returns the distinct skip status', () => {
  assert.equal(installClaudePlugin({ discover: () => null }), 2);
});

test('fresh installation builds Renku\'s folder from the clone beside it, without Renku Cloud, and verifies enabled user scope', () => {
  const { options, calls, events, builds } = pluginFixture();
  assert.equal(installClaudePlugin(options), 0);
  assert.deepEqual(calls, [
    ['list', '--json'], ['marketplace', 'list', '--json'],
    ['marketplace', 'add', options.marketplaceDirectory],
    ['install', 'renku@renku', '--scope', 'user', '--json'], ['list', '--json'],
  ]);
  assert.deepEqual(events[2], ['prepare', path.join(path.dirname(options.marketplaceDirectory), 'source')]);
  assert.deepEqual(builds.map(({ folder, cloudConnection }) => ({ folder, cloudConnection })), [{ folder: options.marketplaceDirectory, cloudConnection: false }]);
});

test('repeat setup rebuilds the folder, refreshes the marketplace and updates the user installation', () => {
  const { options, calls, builds } = pluginFixture({ installed: [{ id: 'renku@renku', scope: 'user', enabled: true }], marketplaces: [folderMarketplace] });
  assert.equal(installClaudePlugin(options), 0);
  assert.deepEqual(calls.slice(2, 5), [['mcp', 'get', 'plugin:renku:renku-cloud'], ['marketplace', 'update', 'renku'], ['update', 'renku@renku', '--scope', 'user', '--json']]);
  assert.equal(builds[0].cloudConnection, false);
});

test('Renku Cloud stays in when the folder already has it in', () => {
  const fixture = claudeMarketplaceFixture();
  const checkout = prepareClaudeMarketplaceCheckout(fixture.checkout, { repository: fixture.repository });
  buildClaudePluginFolder({ checkout, folder: fixture.folder, cloudConnection: true });
  const { options, calls, builds } = pluginFixture({ marketplaceDirectory: fixture.folder, marketplaces: [{ name: 'renku', source: 'directory', path: fixture.folder }], installed: [{ id: 'renku@renku', scope: 'user', enabled: true }] });
  assert.equal(installClaudePlugin(options), 0);
  assert.equal(builds[0].cloudConnection, true);
  assert.ok(!calls.some((args) => args[0] === 'mcp'), 'the folder answers; Claude is not asked');
});

for (const [mcpStatus, cloudConnection] of [['connected', true], ['needs authentication', false], ['failed', false], ['missing', false]]) {
  test(`an earlier folder moves with Renku Cloud ${cloudConnection ? 'in' : 'out'} when Claude reports it ${mcpStatus}`, () => {
    const { options, builds, reports } = pluginFixture({ marketplaces: [folderMarketplace], installed: [{ id: 'renku@renku', scope: 'user', enabled: true }], mcpStatus, movedFromEarlierSource: true });
    assert.equal(installClaudePlugin(options), 0);
    assert.equal(builds[0].cloudConnection, cloudConnection);
    assert.equal(reports.filter((line) => line === 'Moved Renku\'s plugin to its new source.').length, 1);
    if (!cloudConnection) assert.ok(!reports.some((line) => /Renku Cloud/.test(line)), 'setup says nothing about Renku Cloud to a person who has not signed in');
  });
}

for (const [mcpStatus, cloudConnection] of [['connected', true], ['needs authentication', false]]) {
  test(`a GitHub GoRenku/renku-plugin marketplace is replaced by Renku's folder, Renku Cloud ${cloudConnection ? 'kept on' : 'off'} (${mcpStatus})`, () => {
    const { options, events, builds, reports } = pluginFixture({ marketplaces: [publishedMarketplace], installed: [{ id: 'renku@renku', scope: 'user', enabled: true }], mcpStatus });
    assert.equal(installClaudePlugin(options), 0);
    assert.equal(builds[0].cloudConnection, cloudConnection);
    const steps = events.map((event) => event.slice(0, 3).join(' '));
    assert.deepEqual(steps.slice(2), [
      'mcp get plugin:renku:renku-cloud', `prepare ${path.join(path.dirname(options.marketplaceDirectory), 'source')}`, 'build',
      'marketplace remove renku', `marketplace add ${options.marketplaceDirectory}`, 'install renku@renku --scope', 'list --json',
    ]);
    assert.ok(!reports.some((line) => /Moved/.test(line)));
  });
}

test('a GitHub marketplace is kept when the clone cannot be updated', () => {
  const { options, calls, reports } = pluginFixture({ marketplaces: [publishedMarketplace] });
  options.prepare = () => { throw new Error('Cannot prepare Claude marketplace: git clone failed'); };
  assert.equal(installClaudePlugin(options), 1);
  assert.ok(!calls.some((args) => args.includes('remove') || args.includes('add')));
  assert.match(reports.at(-1), /^INSTALL013 /);
});

test('Windows command launchers run the Renku Cloud check and the replacement through PowerShell', () => {
  const { options, calls, builds } = pluginFixture({ platform: 'win32', executable: 'C:\\Users\\O\'Brien\\claude.cmd', marketplaces: [publishedMarketplace], mcpStatus: 'connected' });
  assert.equal(installClaudePlugin(options), 0);
  assert.equal(builds[0].cloudConnection, true);
  assert.deepEqual(calls.slice(2, 4), [['mcp', 'get', 'plugin:renku:renku-cloud'], ['marketplace', 'remove', 'renku']]);
});

for (const [name, fixture] of Object.entries({
  disabled: { installed: [{ id: 'renku@renku', scope: 'user', enabled: false }] },
  conflict: { marketplaces: [{ name: 'renku', source: 'github', repo: 'someone/else' }] },
  'local folder elsewhere': { marketplaces: [{ name: 'renku', source: 'directory', path: path.resolve('/somewhere else') }] },
})) {
  test(`${name} preserves existing user choices without mutation`, () => {
    const { options, calls, events, reports } = pluginFixture(fixture);
    assert.equal(installClaudePlugin(options), 1);
    assert.ok(calls.every((args) => args.includes('list')));
    assert.ok(!events.some(([step]) => step === 'prepare' || step === 'build'));
    assert.match(reports.at(-1), /INSTALL013/);
  });
}

for (const fixture of [{ failedCommand: 'install' }, { mutation: { outcome: 'failed', message: 'Denied' } }, { verified: [] }, { verified: [{ id: 'renku@renku', scope: 'project', enabled: true }] }, { verified: [{ id: 'renku@renku', scope: 'user', enabled: false }] }, { verified: [{ id: 'renku@renku', scope: 'user', enabled: true, version: '0.0.9' }] }]) {
  test(`failed setup is reported: ${JSON.stringify(fixture)}`, () => {
    const { options, reports } = pluginFixture(fixture);
    assert.equal(installClaudePlugin(options), 1);
    assert.match(reports.at(-1), /^INSTALL013 /);
  });
}
