import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findClaudeCli } from './discovery.mjs';
import { claudePluginSourcePath, prepareClaudeMarketplaceCheckout } from './checkout.mjs';
import { buildClaudePluginFolder, CLAUDE_RENKU_CLOUD_CONNECTION, readClaudePluginFolderCloudConnection } from './plugin-folder.mjs';
import { claudeCommand } from './command.mjs';

const pluginId = 'renku@renku';
const PUBLISHED_REPOSITORY = 'GoRenku/renku-plugin';

function invoke(executable, args, { execute, env, platform }) {
  const command = claudeCommand(executable, args, { env, platform });
  return execute(command.executable, command.args, { encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024, env, windowsHide: true });
}

function output(result, args) {
  if (result.error || result.status !== 0) throw new Error(`claude ${args.join(' ')} failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
  return result.stdout.trim();
}

function inventory(run, args) {
  const entries = JSON.parse(run([...args, '--json']));
  if (!Array.isArray(entries)) throw new Error(`claude plugin ${args.join(' ')} returned an invalid inventory.`);
  return entries;
}

function sameMarketplace(entry, directory) {
  if (entry.source !== 'directory' || typeof entry.path !== 'string' || !path.isAbsolute(entry.path)) return false;
  const canonical = (value) => existsSync(value) ? realpathSync(value) : path.resolve(value);
  return canonical(entry.path) === canonical(directory);
}

/**
 * Where Claude's `renku` marketplace comes from: none, Renku's folder, or the
 * published plugin on GitHub, which a Renku Cloud person adds by hand and setup
 * replaces with Renku's folder. Any other source is refused and kept.
 */
function marketplaceSource(entry, directory) {
  if (!entry) return 'none';
  if (sameMarketplace(entry, directory)) return 'folder';
  if (entry.source === 'github' && entry.repo === PUBLISHED_REPOSITORY) return 'published';
  throw new Error('Claude marketplace "renku" uses a different source. Resolve that name conflict in Claude and rerun setup; its source was preserved.');
}

/** Whether `claude mcp get` reports the plugin's Renku Cloud connection as connected. A connection Claude does not have is not connected. */
function renkuCloudConnected(executable, runtime) {
  const args = ['mcp', 'get', CLAUDE_RENKU_CLOUD_CONNECTION];
  const result = invoke(executable, args, runtime);
  if (result.error) throw new Error(`claude ${args.join(' ')} failed: ${result.error.message}`);
  return result.status === 0 && /^\s*Status:.*\bConnected\b/m.test(result.stdout || '');
}

/**
 * Sets up Renku's plugin in Claude from Renku's folder. Renku Cloud stays in
 * the folder when it already was, and goes in when Claude reports it
 * connected; otherwise it is left out, so Claude never asks for a sign-in.
 */
export function installClaudePlugin({ marketplaceDirectory, discover = findClaudeCli, prepare = prepareClaudeMarketplaceCheckout, build = buildClaudePluginFolder, execute = spawnSync, env = process.env, platform = process.platform, report = console.log } = {}) {
  try {
    report('Checking for Claude Code or Claude Desktop.');
    const executable = discover({ env, execute });
    if (!executable) {
      report('Claude Code and Claude Desktop were not detected. Skipping Claude plugin setup.');
      return 2;
    }
    report('Claude detected. Setting up the Renku plugin.');
    if (!marketplaceDirectory || !path.isAbsolute(marketplaceDirectory)) throw new Error('Claude setup requires an absolute marketplace directory inside the Renku installation.');
    const runtime = { execute, env, platform };
    const run = (args) => output(invoke(executable, ['plugin', ...args], runtime), ['plugin', ...args]);
    const installed = inventory(run, ['list']).filter((entry) => entry.id === pluginId);
    if (installed.some((entry) => entry.enabled === false)) throw new Error('Renku is explicitly disabled in Claude. Enable it in Claude before rerunning setup; your selection was preserved.');
    const source = marketplaceSource(inventory(run, ['marketplace', 'list']).find((entry) => entry.name === 'renku'), marketplaceDirectory);
    const cloudConnection = readClaudePluginFolderCloudConnection(marketplaceDirectory) || (source !== 'none' && renkuCloudConnected(executable, runtime));
    const checkout = prepare(claudePluginSourcePath(marketplaceDirectory), { env, execute });
    const folder = build({ checkout, folder: marketplaceDirectory, cloudConnection, env, execute });
    if (folder.movedFromEarlierSource) report('Moved Renku\'s plugin to its new source.');
    if (source === 'published') run(['marketplace', 'remove', 'renku']);
    run(source === 'folder' ? ['marketplace', 'update', 'renku'] : ['marketplace', 'add', folder.directory]);
    const action = source !== 'published' && installed.some((entry) => entry.scope === 'user') ? 'update' : 'install';
    const result = JSON.parse(run([action, pluginId, '--scope', 'user', '--json']).split(/\r?\n/).at(-1));
    if (result.outcome !== 'ok') throw new Error(`Claude plugin ${action} did not succeed: ${result.message || result.failureCode || 'unexpected result'}`);
    const verified = inventory(run, ['list']).find((entry) => entry.id === pluginId && entry.scope === 'user');
    if (!verified || verified.enabled !== true) throw new Error('Claude did not report an enabled user-scope renku@renku plugin after setup.');
    if (verified.version !== checkout.version) throw new Error(`Claude reported Renku plugin version ${verified.version}; expected ${checkout.version} from the updated marketplace.`);
    report('Renku Claude plugin is installed. Start a new Claude Code CLI or local Desktop Code session to use /renku:movie-director.');
    return 0;
  } catch (error) {
    report(`${error.message.startsWith('INSTALL013') ? '' : 'INSTALL013 '}${error.message}`);
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = installClaudePlugin({ marketplaceDirectory: process.argv[2] });
}
