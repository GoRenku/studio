import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { createCodexCli } from '../../distribution/codex-cli.mjs';
import { openCodexAppServer } from '../../distribution/codex-app-server.mjs';
import { installCodexPlugin } from '../../distribution/install-codex-plugin.mjs';
import { setUpCodexConnections } from '../../distribution/codex-plugin-connections.mjs';
import { EARLIER_PLUGIN_REPOSITORY } from '../../distribution/earlier-plugin-source.mjs';

const enabled = process.env.RENKU_TEST_CODEX_EXECUTABLE && process.env.RENKU_TEST_CODEX_PUBLIC_MARKETPLACE === '1';

/** A Codex CLI, and installer options, that only ever touch a temporary CODEX_HOME. */
function temporaryCodex() {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'renku-public-plugin-')));
  const env = { ...process.env, CODEX_HOME: home };
  for (const key of Object.keys(env).filter((key) => key.toUpperCase() === 'PATH')) delete env[key];
  env.PATH = `${path.dirname(process.env.RENKU_TEST_CODEX_EXECUTABLE)}${path.delimiter}${process.env.PATH || ''}`;
  const cli = createCodexCli({ env });
  const records = [];
  const reports = [];
  const options = {
    run: cli.plugin,
    setUpConnections: () => setUpCodexConnections({ openAppServer: () => openCodexAppServer(() => cli.startAppServer(home)), listMcpServers: () => cli.mcp(['list', '--json']) }),
    record: async (installed) => records.push(installed),
    report: (message) => reports.push(message),
  };
  return { home, env, cli, records, reports, options };
}

/**
 * The same Codex, whose Git reads the earlier source as it was at v0.5.1, the
 * last release with its own marketplace. Codex still records the GitHub address.
 */
function codexWithEarlierSource(env) {
  const folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'renku-earlier-source-')));
  const repository = path.join(folder, 'studio-skills.git');
  execFileSync('git', ['clone', '--quiet', '--bare', EARLIER_PLUGIN_REPOSITORY, repository]);
  execFileSync('git', ['-C', repository, 'update-ref', 'refs/heads/main', 'v0.5.1^{commit}']);
  const gitConfig = path.join(folder, 'gitconfig');
  writeFileSync(gitConfig, `[url "${pathToFileURL(repository).href}"]\n\tinsteadOf = ${EARLIER_PLUGIN_REPOSITORY}\n`);
  return createCodexCli({ env: { ...env, GIT_CONFIG_GLOBAL: gitConfig } });
}

async function assertSkillsLoaded({ cli, home }) {
  const server = await openCodexAppServer(() => cli.startAppServer(home));
  try {
    const { data } = await server.request('skills/list', { cwds: [home], forceReload: true });
    assert.deepEqual(data[0].errors, []);
    assert.ok(data[0].skills.some((entry) => entry.pluginId === 'renku@renku' && entry.name === 'renku:movie-director' && entry.enabled));
  } finally {
    await server.close();
  }
}

function renkuMarketplaceSource(cli) {
  return cli.plugin(['marketplace', 'list', '--json']).marketplaces.find((entry) => entry.name === 'renku')?.marketplaceSource;
}

// S1, then S3: a fresh install, then setup again over the published marketplace.
test('public Renku marketplace installs and updates through the installer', { skip: !enabled }, async () => {
  const codex = temporaryCodex();
  assert.equal(await installCodexPlugin(codex.options), true, codex.reports.join('\n'));
  assert.equal(await installCodexPlugin(codex.options), true, codex.reports.join('\n'));
  assert.deepEqual(codex.records, [false, true, false, true]);
  assert.ok(!codex.reports.some((message) => /Moved/.test(message)));
  await assertSkillsLoaded(codex);
});

// S2: Codex as Renku v0.1.37 left it, with the `renku` marketplace from the earlier source.
test('a v0.1.37 Codex moves from the earlier source to the published marketplace', { skip: !enabled }, async () => {
  const codex = temporaryCodex();
  const earlier = codexWithEarlierSource(codex.env);
  earlier.plugin(['marketplace', 'add', EARLIER_PLUGIN_REPOSITORY, '--json']);
  earlier.plugin(['add', 'renku@renku', '--json']);
  assert.deepEqual(renkuMarketplaceSource(codex.cli), { sourceType: 'git', source: EARLIER_PLUGIN_REPOSITORY });
  assert.equal(await installCodexPlugin(codex.options), true, codex.reports.join('\n'));
  assert.equal(codex.reports.filter((message) => message === 'Moved Renku\'s plugin to its new source.').length, 1, codex.reports.join('\n'));
  assert.deepEqual(renkuMarketplaceSource(codex.cli), { sourceType: 'git', source: 'https://github.com/GoRenku/renku-plugin.git' });
  await assertSkillsLoaded(codex);
});
