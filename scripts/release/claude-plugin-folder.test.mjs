import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { prepareClaudeMarketplaceCheckout } from '../../distribution/claude/checkout.mjs';
import { buildClaudePluginFolder, readClaudePluginFolderCloudConnection, writeClaudePluginFolderCloudConnection } from '../../distribution/claude/plugin-folder.mjs';
import { claudeMarketplaceFixture, earlierClaudeClone, PUBLISHED_CONNECTIONS } from './fixtures/claude-marketplace.mjs';

const CONNECTION_FILE = path.join('renku', 'claude.mcp.json');

function files(root, directory = root) {
  const entries = {};
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) Object.assign(entries, files(root, file));
    else entries[path.relative(root, file)] = readFileSync(file, 'utf8');
  }
  return entries;
}

function setup() {
  const fixture = claudeMarketplaceFixture();
  const checkout = prepareClaudeMarketplaceCheckout(fixture.checkout, { repository: fixture.repository });
  return { ...fixture, checkoutResult: checkout };
}

function siblings(folder) {
  return readdirSync(path.dirname(folder)).sort();
}

test('the folder is built without Renku Cloud by default, and equals the clone everywhere else', () => {
  const { checkoutResult, checkout, folder } = setup();
  const built = buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  assert.equal(built.movedFromEarlierSource, false);
  assert.equal(readClaudePluginFolderCloudConnection(folder), false);
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, CONNECTION_FILE), 'utf8')), { mcpServers: {} });
  const clone = files(checkout);
  const expected = Object.fromEntries(Object.entries(clone).filter(([file]) => file === path.join('.claude-plugin', 'marketplace.json') || file.startsWith(`renku${path.sep}`)));
  const actual = files(folder);
  delete expected[CONNECTION_FILE];
  delete actual[CONNECTION_FILE];
  assert.deepEqual(actual, expected);
  assert.deepEqual(siblings(folder), ['renku', 'source']);
});

test('the folder is built with Renku Cloud when asked, as published', () => {
  const { checkoutResult, checkout, folder } = setup();
  buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: true });
  assert.equal(readClaudePluginFolderCloudConnection(folder), true);
  assert.equal(readFileSync(path.join(folder, CONNECTION_FILE), 'utf8'), readFileSync(path.join(checkout, CONNECTION_FILE), 'utf8'));
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, CONNECTION_FILE), 'utf8')), PUBLISHED_CONNECTIONS);
});

test('a rebuild replaces the folder with the updated clone', () => {
  const { checkoutResult, repository, checkout, folder, release } = setup();
  buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  release('0.2.0', 'updated-command');
  const updated = prepareClaudeMarketplaceCheckout(checkout, { repository });
  buildClaudePluginFolder({ checkout: updated, folder, cloudConnection: false });
  assert.match(readFileSync(path.join(folder, 'renku', 'skills', 'updated-command', 'SKILL.md'), 'utf8'), /0\.2\.0/);
  assert.deepEqual(siblings(folder), ['renku', 'source']);
});

test('writing the connection changes that one file only', () => {
  const { checkoutResult, folder } = setup();
  buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  const off = files(folder);
  writeClaudePluginFolderCloudConnection({ checkout: checkoutResult, folder, on: true });
  const on = files(folder);
  assert.equal(readClaudePluginFolderCloudConnection(folder), true);
  assert.deepEqual(Object.keys(on).sort(), Object.keys(off).sort());
  assert.deepEqual(Object.keys(on).filter((file) => on[file] !== off[file]), [CONNECTION_FILE]);
  writeClaudePluginFolderCloudConnection({ checkout: checkoutResult, folder, on: false });
  assert.deepEqual(files(folder), off);
  assert.equal(readClaudePluginFolderCloudConnection(folder), false);
});

test('only the renku-cloud entry is left out; other connections stay', () => {
  const { checkoutResult, checkout, folder } = setup();
  const connections = { mcpServers: { ...PUBLISHED_CONNECTIONS.mcpServers, other: { type: 'http', url: 'https://example.invalid/mcp' } } };
  writeFileSync(path.join(checkout, CONNECTION_FILE), JSON.stringify(connections));
  buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, CONNECTION_FILE), 'utf8')), { mcpServers: { other: connections.mcpServers.other } });
});

for (const [name, failing] of [['moving the earlier folder aside', 0], ['putting the new folder in place', 1]]) {
  test(`a failed build keeps the earlier folder: ${name}`, () => {
    const { checkoutResult, repository, checkout, folder, release } = setup();
    buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: true });
    const before = files(folder);
    release('0.2.0', 'updated-command');
    const updated = prepareClaudeMarketplaceCheckout(checkout, { repository });
    let renames = 0;
    const rename = (from, to) => {
      if (renames++ === failing) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      renameSync(from, to);
    };
    assert.throws(() => buildClaudePluginFolder({ checkout: updated, folder, cloudConnection: false, rename }), /The earlier folder was kept\. Close Claude and run renku update skills\./);
    assert.deepEqual(files(folder), before);
    assert.deepEqual(siblings(folder), ['renku', 'source']);
  });
}

test('a manifest that names no connection file fails and keeps the folder', () => {
  const { checkoutResult, folder } = setup();
  buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  const before = files(folder);
  const { mcpServers: _named, ...manifest } = checkoutResult.manifest;
  assert.throws(() => buildClaudePluginFolder({ checkout: { ...checkoutResult, manifest }, folder, cloudConnection: false }), /names no connection file in mcpServers/);
  assert.deepEqual(files(folder), before);
});

test('a clean clone of the earlier source is moved', () => {
  const { root, checkoutResult, folder } = setup();
  earlierClaudeClone(root, folder);
  const built = buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false });
  assert.equal(built.movedFromEarlierSource, true);
  assert.equal(existsSync(path.join(folder, '.git')), false);
  assert.equal(existsSync(path.join(folder, 'skills', 'earlier-command')), false);
  assert.ok(existsSync(path.join(folder, 'renku', '.claude-plugin', 'plugin.json')));
  assert.deepEqual(siblings(folder), ['renku', 'source']);
});

for (const state of ['local change', 'local commit', 'different origin']) {
  test(`a clone with a ${state} is refused and kept`, () => {
    const { root, checkoutResult, folder } = setup();
    const { git } = earlierClaudeClone(root, folder);
    if (state === 'different origin') git(['remote', 'set-url', 'origin', 'https://example.invalid/other.git'], folder);
    else {
      writeFileSync(path.join(folder, 'notes.txt'), 'Keep this');
      if (state === 'local commit') {
        git(['add', 'notes.txt'], folder);
        git(['-c', 'user.name=Renku Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'Local work'], folder);
      }
    }
    const before = git(['rev-parse', 'HEAD'], folder);
    assert.throws(() => buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false }), /Existing files were preserved|Preserve or resolve them/);
    assert.equal(git(['rev-parse', 'HEAD'], folder), before);
    if (state !== 'different origin') assert.equal(readFileSync(path.join(folder, 'notes.txt'), 'utf8'), 'Keep this');
    assert.deepEqual(siblings(folder), ['renku', 'source']);
  });
}

test('files Renku did not put there are refused and kept', () => {
  const { checkoutResult, folder } = setup();
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'notes.txt'), 'Keep this');
  assert.throws(() => buildClaudePluginFolder({ checkout: checkoutResult, folder, cloudConnection: false }), /Existing files were preserved/);
  assert.equal(readFileSync(path.join(folder, 'notes.txt'), 'utf8'), 'Keep this');
});

test('a folder Renku has not built, or that does not exist, has no Renku Cloud connection', () => {
  const { root, folder } = setup();
  assert.equal(readClaudePluginFolderCloudConnection(folder), false);
  earlierClaudeClone(root, folder);
  assert.equal(readClaudePluginFolderCloudConnection(folder), false);
});

test('the connection is not written into a folder Renku has not built', () => {
  const { root, checkoutResult, folder } = setup();
  earlierClaudeClone(root, folder);
  assert.throws(() => writeClaudePluginFolderCloudConnection({ checkout: checkoutResult, folder, on: true }), /is not set up\. Run renku update skills/);
});
