// The folder Claude reads Renku's plugin from, `<install folder>/plugins/claude/renku`
// (plan 0272). Claude loads a plugin from a marketplace added from a local
// folder in place, at every session start, so this folder decides what Claude
// loads. Setup builds it from the clean clone in `source/`: the marketplace
// file and the plugin, equal to the published ones except that the
// `renku-cloud` connection is left out until the person signs in to Renku
// Cloud. Nothing here reads or writes a Claude settings file.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EARLIER_PLUGIN_REPOSITORY } from '../earlier-plugin-source.mjs';
import { RENKU_CLOUD_CONNECTION } from '../codex-plugin-connections.mjs';
import { CLAUDE_PLUGIN_DIRECTORY } from './checkout.mjs';

const MARKETPLACE_FILE = path.join('.claude-plugin', 'marketplace.json');
const PLUGIN_MANIFEST = path.join(CLAUDE_PLUGIN_DIRECTORY, '.claude-plugin', 'plugin.json');

/** The name Claude gives the folder's `renku-cloud` connection. */
export const CLAUDE_RENKU_CLOUD_CONNECTION = `plugin:renku:${RENKU_CLOUD_CONNECTION}`;

/** `<install folder>/plugins/claude/renku`, the folder Claude's `renku` marketplace points at. */
export function claudePluginFolderPath(installRoot) {
  return path.join(installRoot, 'plugins', 'claude', 'renku');
}

/** The connection file the plugin's manifest names in `mcpServers`, relative to the marketplace folder. */
function connectionFile(manifest, owner) {
  const file = manifest.mcpServers;
  const relative = typeof file === 'string' ? path.normalize(file) : '';
  if (!relative || path.isAbsolute(relative) || relative.startsWith('..')) {
    throw new Error(`The Renku plugin manifest in ${owner} names no connection file in mcpServers.`);
  }
  return path.join(CLAUDE_PLUGIN_DIRECTORY, relative);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** The connection file's text: as published when on, without the `renku-cloud` entry when off. */
function connectionText(checkout, on) {
  const published = path.join(checkout.directory, connectionFile(checkout.manifest, checkout.directory));
  const text = readFileSync(published, 'utf8');
  if (on) return text;
  const connections = JSON.parse(text);
  if (!connections.mcpServers || typeof connections.mcpServers !== 'object') throw new Error(`The connection file ${published} has no mcpServers.`);
  const { [RENKU_CLOUD_CONNECTION]: _left, ...mcpServers } = connections.mcpServers;
  return `${JSON.stringify({ ...connections, mcpServers }, null, 2)}\n`;
}

/** Whether the folder is one Renku built: the plugin in `renku/`, and no Git clone. */
export function isBuiltClaudePluginFolder(folder) {
  return !existsSync(path.join(folder, '.git')) && existsSync(path.join(folder, PLUGIN_MANIFEST));
}

/** Whether the folder's connection file has the `renku-cloud` entry. A folder Renku has not built has none. */
export function readClaudePluginFolderCloudConnection(folder) {
  if (!isBuiltClaudePluginFolder(folder)) return false;
  const connections = readJson(path.join(folder, connectionFile(readJson(path.join(folder, PLUGIN_MANIFEST)), folder)));
  return Object.hasOwn(connections.mcpServers ?? {}, RENKU_CLOUD_CONNECTION);
}

/** Puts the `renku-cloud` entry into the folder or takes it out, writing only the connection file, through a temporary file. */
export function writeClaudePluginFolderCloudConnection({ checkout, folder, on }) {
  if (!isBuiltClaudePluginFolder(folder)) {
    throw new Error(`Renku's Claude plugin folder ${folder} is not set up. Run renku update skills, then try again.`);
  }
  const target = path.join(folder, connectionFile(checkout.manifest, checkout.directory));
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, connectionText(checkout, on));
  renameSync(temporary, target);
}

/**
 * What is at the folder today: nothing, a folder Renku built, or a clone of
 * the earlier source that setup may move. A clone of the earlier source with
 * changes or commits of its own, a clone of any other source, or other files
 * are refused and kept.
 */
function inspectFolder(folder, { execute, env }) {
  if (!existsSync(folder)) return 'absent';
  if (!existsSync(path.join(folder, '.git'))) {
    if (existsSync(path.join(folder, MARKETPLACE_FILE))) return 'built';
    throw new Error(`Claude plugin folder ${folder} holds files Renku did not put there. Existing files were preserved.`);
  }
  const git = (args) => {
    const result = execute('git', ['-C', folder, ...args], { encoding: 'utf8', timeout: 60000, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`Cannot inspect Claude plugin folder ${folder}: git ${args[0]} failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    return result.stdout.trim();
  };
  if (realpathSync.native(git(['rev-parse', '--show-toplevel'])) !== realpathSync.native(folder)) throw new Error(`Claude plugin folder ${folder} is not a checkout root. Existing files were preserved.`);
  if (git(['remote', 'get-url', 'origin']) !== EARLIER_PLUGIN_REPOSITORY) throw new Error(`Claude plugin folder ${folder} is a Git checkout of a different origin. Existing files were preserved.`);
  if (git(['status', '--porcelain'])) throw new Error(`Claude plugin folder ${folder} has local changes. Preserve or resolve them before rerunning setup.`);
  if (git(['rev-list', '--max-count=1', 'HEAD', '--not', '--remotes=origin'])) throw new Error(`Claude plugin folder ${folder} has commits of its own. Preserve or resolve them before rerunning setup.`);
  return 'earlier';
}

/** Puts `built` in `folder`'s place. When the earlier folder cannot be moved aside, it is kept as it was. */
function replaceFolder(built, folder, rename) {
  if (!existsSync(folder)) {
    rename(built, folder);
    return;
  }
  const previous = `${built}-previous`;
  try {
    rename(folder, previous);
  } catch (error) {
    throw new Error(`Cannot replace Claude plugin folder ${folder}: ${error.message}. The earlier folder was kept. Close Claude and run renku update skills.`, { cause: error });
  }
  try {
    rename(built, folder);
  } catch (error) {
    rename(previous, folder);
    throw new Error(`Cannot replace Claude plugin folder ${folder}: ${error.message}. The earlier folder was kept. Close Claude and run renku update skills.`, { cause: error });
  }
  rmSync(previous, { recursive: true, force: true, maxRetries: 3 });
}

/**
 * Builds the folder from the clone: the marketplace file and the plugin, and
 * the connection file with or without the `renku-cloud` entry. Built in a new
 * folder beside `folder`, then put in its place; a failure leaves the earlier
 * folder as it was. Answers the folder and whether it replaced a clone of the
 * earlier source.
 */
export function buildClaudePluginFolder({ checkout, folder, cloudConnection, execute = spawnSync, env = process.env, rename = renameSync }) {
  if (!folder || !path.isAbsolute(folder)) throw new Error('Claude plugin folder must be an absolute path inside the Renku installation.');
  const earlier = inspectFolder(folder, { execute, env }) === 'earlier';
  const connections = connectionText(checkout, cloudConnection);
  mkdirSync(path.dirname(folder), { recursive: true });
  const built = mkdtempSync(path.join(path.dirname(folder), '.renku-plugin-'));
  try {
    cpSync(path.join(checkout.directory, MARKETPLACE_FILE), path.join(built, MARKETPLACE_FILE));
    cpSync(path.join(checkout.directory, CLAUDE_PLUGIN_DIRECTORY), path.join(built, CLAUDE_PLUGIN_DIRECTORY), { recursive: true });
    writeFileSync(path.join(built, connectionFile(checkout.manifest, checkout.directory)), connections);
    replaceFolder(built, folder, rename);
  } finally {
    rmSync(built, { recursive: true, force: true, maxRetries: 3 });
  }
  return { directory: realpathSync(folder), movedFromEarlierSource: earlier };
}
