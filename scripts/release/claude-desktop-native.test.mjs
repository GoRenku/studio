import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { findClaudeCli } from '../../distribution/claude/discovery.mjs';
import { installClaudePlugin } from '../../distribution/claude/plugin.mjs';
import { prepareClaudeMarketplaceCheckout } from '../../distribution/claude/checkout.mjs';
import { claudeCommand } from '../../distribution/claude/command.mjs';
import { claudeMarketplaceFixture, earlierClaudeClone } from './fixtures/claude-marketplace.mjs';

const enabled = process.env.RENKU_TEST_CLAUDE_DESKTOP === '1';

// Opt-in network acceptance. Never use the real user profile or copy credentials.
// S1: a fresh install, computer only.
test('Native Claude Code installs, updates and loads public Renku commands in a temporary profile', { skip: !enabled }, async (t) => {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'renku-claude-acceptance-'));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: profile };
  const executable = findClaudeCli({ env });
  assert.ok(executable, 'A compatible native Claude Code CLI or initialized Desktop Code runtime is required');
  t.diagnostic(`Temporary profile: ${profile}; Selected CLI: ${executable}`);
  const entrypoint = fileURLToPath(new URL('../../distribution/claude/plugin.mjs', import.meta.url));
  const linkedDirectory = path.join(profile, 'linked-distribution');
  symlinkSync(path.dirname(entrypoint), linkedDirectory, process.platform === 'win32' ? 'junction' : 'dir');
  const folder = path.join(profile, 'installation', 'plugins', 'claude', 'renku');
  for (const script of [entrypoint, path.join(linkedDirectory, 'plugin.mjs')]) {
    const result = spawnSync(process.execPath, [script, folder], { env, encoding: 'utf8', timeout: 240000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Renku Claude plugin is installed/);
    assert.doesNotMatch(result.stdout, /Renku Cloud/);
  }
  assertReadFromFolder(executable, env, profile, folder);
  assert.ok(existsSync(path.join(profile, 'installation', 'plugins', 'claude', 'source', '.git')), 'the clean clone sits beside the folder');
  const commands = await loadCommands(executable, env, profile);
  assert.ok(commands.includes('renku:movie-director'));
  t.diagnostic(`Fresh native Code process loaded ${commands.length} Renku commands, including renku:movie-director, read from ${folder} with no Renku Cloud connection. No model request or Desktop UI automation was performed.`);
});

test('Native Claude Code loads an actual new plugin version after the managed checkout updates', { skip: !enabled }, async (t) => {
  const fixture = claudeMarketplaceFixture();
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(fixture.root, 'claude-profile') };
  const executable = findClaudeCli({ env });
  assert.ok(executable);
  const reports = [];
  const options = fixtureSetup(fixture, env, reports);
  assert.equal(installClaudePlugin(options), 0, reports.join('\n'));
  assert.ok(!(await loadCommands(executable, env, fixture.root)).includes('renku:updated-command'));
  fixture.release('0.2.0', 'updated-command');
  assert.equal(installClaudePlugin(options), 0, reports.join('\n'));
  assert.ok((await loadCommands(executable, env, fixture.root)).includes('renku:updated-command'));
  t.diagnostic(`Temporary fixture ${fixture.root}: installed 0.1.0, advanced Git source to 0.2.0, verified installed version and fresh renku:updated-command visibility.`);
});

test('Desktop-only discovery installs and loads the plugin without a terminal CLI', { skip: !enabled }, async (t) => {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'renku-desktop-only-'));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: profile };
  const discoveryEnv = { ...env };
  for (const key of Object.keys(discoveryEnv).filter((key) => key.toUpperCase() === 'PATH')) delete discoveryEnv[key];
  const cacheRoot = process.platform === 'win32'
    ? path.join(process.env.APPDATA, 'Claude', 'claude-code')
    : path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
  const executable = findClaudeCli({ env: discoveryEnv, home: profile, cacheRoot });
  assert.ok(executable, 'An initialized native Desktop Code runtime is required');
  const reports = [];
  assert.equal(installClaudePlugin({ discover: () => executable, env, marketplaceDirectory: path.join(profile, 'marketplace'), report: (message) => reports.push(message) }), 0, reports.join('\n'));
  assert.ok((await loadCommands(executable, env, profile)).includes('renku:movie-director'));
  t.diagnostic(`Desktop-only runtime ${executable}; temporary profile ${profile}.`);
});

test('Windows command launcher installs and loads Renku in an isolated Claude profile', { skip: process.platform !== 'win32' || !enabled }, async (t) => {
  const fixture = claudeMarketplaceFixture();
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(fixture.root, 'claude-profile') };
  const executable = findClaudeCli({ env });
  assert.ok(executable, 'A compatible Claude CLI is required');
  const directory = path.join(fixture.root, "Claude O'Brien 日本語 $launcher");
  mkdirSync(directory);
  const launcher = path.join(directory, 'claude.cmd');
  env.RENKU_TEST_CLAUDE_TARGET = executable;
  writeFileSync(launcher, '@echo off\r\n"%RENKU_TEST_CLAUDE_TARGET%" %*\r\n');
  const inheritedPath = Object.entries(env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] || '';
  for (const key of Object.keys(env).filter((key) => key.toUpperCase() === 'PATH')) delete env[key];
  env.PATH = `${directory};${inheritedPath}`;
  assert.equal(findClaudeCli({ env }), launcher, 'The test must exercise the command launcher even when a native executable is installed');
  const reports = [];
  assert.equal(installClaudePlugin(fixtureSetup(fixture, env, reports)), 0, reports.join('\n'));
  assert.ok((await loadCommands(launcher, env, fixture.root)).includes('renku:movie-director'));
  assertReadFromFolder(launcher, env, fixture.root, fixture.folder);
  t.diagnostic(`Command launcher ${launcher}; isolated profile ${env.CLAUDE_CONFIG_DIR}. No model request was submitted.`);
});

// S2: a computer Renku v0.1.37 set up, with its clone of the earlier source at Renku's folder.
test('A v0.1.37 computer moves to the published plugin in Renku\'s folder', { skip: !enabled }, async (t) => {
  const fixture = claudeMarketplaceFixture();
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(fixture.root, 'claude-profile') };
  const executable = findClaudeCli({ env });
  assert.ok(executable);
  earlierClaudeClone(fixture.root, fixture.folder);
  claude(executable, env, fixture.root, ['plugin', 'marketplace', 'add', fixture.folder]);
  claude(executable, env, fixture.root, ['plugin', 'install', 'renku@renku', '--scope', 'user']);
  assert.equal(pluginVersion(executable, env, fixture.root), '0.0.9');
  const reports = [];
  assert.equal(installClaudePlugin(fixtureSetup(fixture, env, reports)), 0, reports.join('\n'));
  assert.equal(reports.filter((line) => line === 'Moved Renku\'s plugin to its new source.').length, 1, reports.join('\n'));
  assert.equal(pluginVersion(executable, env, fixture.root), '0.1.0');
  assert.equal(existsSync(path.join(fixture.folder, '.git')), false);
  assertReadFromFolder(executable, env, fixture.root, fixture.folder);
  const commands = await loadCommands(executable, env, fixture.root);
  assert.ok(commands.includes('renku:movie-director') && !commands.includes('renku:earlier-command'), commands.join(', '));
  t.diagnostic(`Temporary fixture ${fixture.root}: the earlier clone at ${fixture.folder} was replaced by the built folder; Claude updated 0.0.9 to 0.1.0 in place.`);
});

// S3: the published plugin added to Claude from GitHub first, then Renku installed.
test('A Claude that has the published plugin from GitHub moves to Renku\'s folder', { skip: !enabled }, async (t) => {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'renku-cloud-first-'));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(profile, 'claude-profile') };
  const executable = findClaudeCli({ env });
  assert.ok(executable);
  claude(executable, env, profile, ['plugin', 'marketplace', 'add', 'GoRenku/renku-plugin']);
  claude(executable, env, profile, ['plugin', 'install', 'renku@renku', '--scope', 'user']);
  assert.match(claude(executable, env, profile, ['mcp', 'list']), /plugin:renku:renku-cloud/, 'the published plugin brings its Renku Cloud connection');
  const folder = path.join(profile, 'installation', 'plugins', 'claude', 'renku');
  const reports = [];
  assert.equal(installClaudePlugin({ env, marketplaceDirectory: folder, report: (message) => reports.push(message) }), 0, reports.join('\n'));
  assertReadFromFolder(executable, env, profile, folder);
  assert.ok((await loadCommands(executable, env, profile)).includes('renku:movie-director'));
  t.diagnostic(`Temporary profile ${profile}: GitHub marketplace replaced by ${folder}; Renku Cloud, not signed in, is out of the folder.`);
});

// S6: a Claude session stays open while setup replaces the folder.
test('Setup replaces the folder while a Claude session is open, and the next session reads it', { skip: !enabled }, async (t) => {
  const fixture = claudeMarketplaceFixture();
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(fixture.root, 'claude-profile') };
  const executable = findClaudeCli({ env });
  assert.ok(executable);
  const reports = [];
  const options = fixtureSetup(fixture, env, reports);
  assert.equal(installClaudePlugin(options), 0, reports.join('\n'));
  const open = await openSession(executable, env, fixture.root);
  let status;
  try {
    assert.ok(open.commands.includes('renku:movie-director'));
    fixture.release('0.2.0', 'updated-command');
    status = installClaudePlugin(options);
  } finally {
    await open.close();
  }
  if (status !== 0) {
    // Windows can refuse to move a folder Claude has a file open in (W2): the earlier folder is kept and setup names the fix.
    assert.equal(process.platform, 'win32', reports.join('\n'));
    assert.match(reports.at(-1), /^INSTALL013 .*The earlier folder was kept\. Close Claude and run renku update skills\./);
    assert.match(readFileSync(path.join(fixture.folder, 'renku', '.claude-plugin', 'plugin.json'), 'utf8'), /"0\.1\.0"/);
    assert.equal(installClaudePlugin(options), 0, reports.join('\n'));
    t.diagnostic('Windows kept the earlier folder while the session was open; the rerun after closing it succeeded.');
  }
  assert.ok((await loadCommands(executable, env, fixture.root)).includes('renku:updated-command'));
  t.diagnostic(`Temporary fixture ${fixture.root}: replaced the folder with a session open (setup status ${status}); the next session loaded 0.2.0.`);
});

function fixtureSetup(fixture, env, reports) {
  return {
    env, marketplaceDirectory: fixture.folder, report: (message) => reports.push(message),
    prepare: (checkout, runtime) => prepareClaudeMarketplaceCheckout(checkout, { ...runtime, repository: fixture.repository }),
  };
}

function claude(executable, env, cwd, args) {
  const command = claudeCommand(executable, args, { env });
  const result = spawnSync(command.executable, command.args, { env, cwd, encoding: 'utf8', timeout: 240000, windowsHide: true });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `claude ${args.join(' ')}: ${result.stdout}${result.stderr}`);
  return result.stdout;
}

function pluginVersion(executable, env, cwd) {
  return JSON.parse(claude(executable, env, cwd, ['plugin', 'list', '--json'])).find((entry) => entry.id === 'renku@renku' && entry.scope === 'user')?.version;
}

/** Claude reads the plugin from Renku's folder, and has no Renku Cloud connection: the person was never signed in. */
function assertReadFromFolder(executable, env, cwd, folder) {
  const marketplace = JSON.parse(claude(executable, env, cwd, ['plugin', 'marketplace', 'list', '--json'])).find((entry) => entry.name === 'renku');
  assert.equal(marketplace?.source, 'directory', JSON.stringify(marketplace));
  assert.equal(realpathSync(marketplace.path), realpathSync(folder));
  assert.doesNotMatch(claude(executable, env, cwd, ['mcp', 'list']), /renku-cloud/);
}

async function loadCommands(executable, env, profile) {
  const session = await openSession(executable, env, profile);
  await session.close();
  return session.commands;
}

/** Starts a Claude Code session and reads the commands it loaded; the session stays open until close. */
async function openSession(executable, env, profile) {
  const command = claudeCommand(executable, ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '-p'], { env });
  const child = spawn(command.executable, command.args, { env, cwd: profile, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const close = () => closeSession(child);
  try {
    const initialized = await new Promise((resolve, reject) => {
      let pending = '';
      let stderr = '';
      const timer = setTimeout(() => reject(new Error(`Claude initialization timed out: ${stderr}`)), 30000);
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.stdin.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Claude exited before initialization (${code}): ${stderr}`)); });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.stdout.on('data', (chunk) => {
        pending += chunk;
        let newline;
        while ((newline = pending.indexOf('\n')) !== -1) {
          const line = pending.slice(0, newline);
          pending = pending.slice(newline + 1);
          try {
            const event = JSON.parse(line);
            if (event.type === 'control_response' && event.response?.request_id === 'renku-acceptance') {
              clearTimeout(timer);
              resolve(event.response);
            }
          } catch (error) { clearTimeout(timer); reject(error); }
        }
      });
      child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'renku-acceptance', request: { subtype: 'initialize' } })}\n`);
    });
    assert.equal(initialized.subtype, 'success');
    const commands = initialized.response.commands.map((entry) => entry.name).filter((name) => name.startsWith('renku:'));
    return { commands, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function closeSession(child) {
  child.stdin.end();
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (process.platform === 'win32') {
          spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000, stdio: 'ignore' });
        } else {
          child.kill();
        }
        resolve();
      }, 1000);
      child.once('close', () => { clearTimeout(timer); resolve(); });
    });
  }
}
