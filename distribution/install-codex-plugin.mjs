import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { openCodexAppServer } from './codex-app-server.mjs';
import { createCodexCli } from './codex-cli.mjs';
import { setUpCodexConnections } from './codex-plugin-connections.mjs';
import { EARLIER_PLUGIN_REPOSITORY } from './earlier-plugin-source.mjs';

const marketplace = 'renku';
const pluginId = 'renku@renku';

function isGitSource(source, repository) {
  return source?.sourceType === 'git' && source.source === repository;
}

/**
 * Whether Codex's `renku` marketplace has to move from the earlier source
 * before the published one is added. Any source but the published one and the
 * earlier one is refused and kept.
 */
function movesFromEarlierSource(source) {
  if (isGitSource(source, EARLIER_PLUGIN_REPOSITORY)) return true;
  if (isGitSource(source, 'https://github.com/GoRenku/renku-plugin.git')) return false;
  throw new Error('INSTALL011 The Renku marketplace uses a different source. Keep your chosen source; resolve the marketplace conflict before retrying.');
}

function assertEnabled(plugin) {
  if (plugin && plugin.enabled === false) {
    throw new Error('INSTALL011 Renku is disabled in Codex. Enable it explicitly in Codex before retrying.');
  }
}

export async function installCodexPlugin({ run, setUpConnections, record, report = console.log }) {
  await record(false);
  try {
    let cli;
    const codex = () => (cli ??= createCodexCli());
    run ??= (args) => codex().plugin(args);
    setUpConnections ??= () => setUpCodexConnections({
      openAppServer: () => openCodexAppServer(() => codex().startAppServer(homedir())),
      listMcpServers: () => codex().mcp(['list', '--json']),
    });
    const plugins = run(['list', '--json']);
    assertEnabled(plugins.installed.find((plugin) => plugin.pluginId === pluginId));
    const sources = run(['marketplace', 'list', '--json']);
    const existing = sources.marketplaces.find((entry) => entry.name === marketplace);
    const moved = existing ? movesFromEarlierSource(existing.marketplaceSource) : false;
    if (moved) run(['marketplace', 'remove', marketplace, '--json']);
    run(['marketplace', 'add', 'GoRenku/renku-plugin', '--json']);
    run(['marketplace', 'upgrade', marketplace, '--json']);
    run(['add', pluginId, '--json']);
    const installed = run(['list', '--json']).installed.find((plugin) => plugin.pluginId === pluginId);
    assertEnabled(installed);
    if (!installed || installed.installed !== true || installed.enabled !== true) {
      throw new Error('INSTALL011 Codex did not verify Renku as installed and enabled.');
    }
    try {
      await setUpConnections();
    } catch (error) {
      throw new Error(`INSTALL014 Renku's Codex connections were not switched: ${error.message}`);
    }
    await record(true);
    if (moved) report('Moved Renku\'s plugin to its new source.');
    report('Renku Codex plugin installed and enabled. Restart Codex Desktop to load it.');
    return true;
  } catch (error) {
    if (error.code === 'CONFIG017') throw error;
    if (error.code === 'ENOENT' || /unrecognized subcommand ['"](?:plugin|marketplace|list|add|upgrade)['"]/.test(error.message)) {
      report('No compatible Codex CLI was found on PATH or in Codex Desktop; plugin installation skipped.');
    } else {
      report(`Renku Codex plugin was not installed: ${error.message}`);
    }
    return false;
  }
}

/**
 * Keeps Renku's Codex permissions file in the Project Library current. A
 * missing file (an install from before Renku wrote it) gets a hint, and a file
 * the user wrote is left alone. Never fails installation.
 */
export async function refreshCodexPermissions({ readSetup, refresh, report = console.log }) {
  try {
    const setup = await readSetup();
    if (setup.status !== 'configured') return;
    const file = await refresh({ projectLibrary: setup.storageRoot });
    if (file.state === 'missing') {
      report(`To let Codex run Renku in ${setup.storageRoot} without approval prompts, run: renku codex permissions set`);
    } else if (file.state === 'foreign') {
      report(`Left your own Codex settings in ${file.path} unchanged.`);
    }
  } catch (error) {
    report(`Renku Codex permissions were not refreshed: ${error.message}`);
  }
}

async function main() {
  const core = await import('../app/node_modules/@gorenku/studio-core/dist/server/index.js');
  if (await installCodexPlugin({ record: core.recordCodexPluginInstallation })) {
    await refreshCodexPermissions({ readSetup: () => core.readRenkuSetup(), refresh: core.refreshCodexPermissionsFile });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`${error.code ?? 'INSTALL011'} ${error.message}`);
    process.exitCode = 1;
  });
}
