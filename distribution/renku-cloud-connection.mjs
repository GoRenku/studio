// Connects or disconnects Renku Cloud in the AI apps on this computer, for
// `renku cloud sign-in` and `renku cloud sign-out` (plan 0269):
//
//   connect     Codex: switch the plugin's renku-cloud connection on, then
//               `codex mcp login renku-cloud`; Claude Code: put renku-cloud
//               into Renku's Claude plugin folder, then
//               `claude mcp login plugin:renku:renku-cloud`
//   disconnect  the matching logouts, then Codex's renku-cloud switched off
//               and renku-cloud taken out of Renku's Claude plugin folder
//
// Each sign-in opens in the person's browser. An app that isn't on this
// computer is skipped with a line saying so. Renku's Claude plugin folder is
// found from RENKU_INSTALL_ROOT (plan 0272).
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudePluginSourcePath, readClaudeMarketplaceCheckout } from './claude/checkout.mjs';
import { claudeCommand } from './claude/command.mjs';
import { findClaudeCli } from './claude/discovery.mjs';
import { CLAUDE_RENKU_CLOUD_CONNECTION, claudePluginFolderPath, isBuiltClaudePluginFolder, readClaudePluginFolderCloudConnection, writeClaudePluginFolderCloudConnection } from './claude/plugin-folder.mjs';
import { openCodexAppServer } from './codex-app-server.mjs';
import { createCodexCli } from './codex-cli.mjs';
import { RENKU_CLOUD_CONNECTION, writeConnectionSwitches } from './codex-plugin-connections.mjs';

/** What one action does in each app, in order. */
export const CONNECTION_ACTIONS = {
  connect: {
    codexSwitch: true,
    codexCommand: ['mcp', 'login', RENKU_CLOUD_CONNECTION],
    claudeFolderConnection: true,
    claudeCommand: ['mcp', 'login', CLAUDE_RENKU_CLOUD_CONNECTION],
  },
  disconnect: {
    codexSwitch: false,
    codexCommand: ['mcp', 'logout', RENKU_CLOUD_CONNECTION],
    claudeFolderConnection: false,
    claudeCommand: ['mcp', 'logout', CLAUDE_RENKU_CLOUD_CONNECTION],
  },
};

function failure(message) {
  return new Error(`INSTALL015 ${message}`);
}

/** Codex: the switch goes first on connect, so the sign-in finds the connection on; last on disconnect. */
export async function changeCodexConnection(action, { codex, openAppServer, execute, report }) {
  const steps = CONNECTION_ACTIONS[action];
  const writeSwitch = async () => {
    const server = await openAppServer();
    try {
      await writeConnectionSwitches(server, [{ connection: RENKU_CLOUD_CONNECTION, enabled: steps.codexSwitch }]);
    } finally {
      await server.close();
    }
  };
  if (steps.codexSwitch) await writeSwitch();
  const command = codex.command(steps.codexCommand);
  const result = execute(command.executable, command.args, { stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) {
    throw failure(`codex ${steps.codexCommand.join(' ')} did not complete${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}.`);
  }
  if (!steps.codexSwitch) await writeSwitch();
  report(action === 'connect' ? 'Codex: Renku Cloud is on and signed in. Start a new chat to use it.' : 'Codex: signed out of Renku Cloud and switched it off.');
}

function writeFolderConnection(pluginFolder, on) {
  try {
    writeClaudePluginFolderCloudConnection({ checkout: readClaudeMarketplaceCheckout(claudePluginSourcePath(pluginFolder)), folder: pluginFolder, on });
  } catch (error) {
    throw failure(`Renku Cloud was not ${on ? 'put into' : 'taken out of'} Renku's Claude plugin folder: ${error.message}`);
  }
}

/**
 * Claude Code: the connection goes into Renku's plugin folder before the
 * sign-in, so Claude finds it, and comes out after the sign-out. Without a
 * folder Renku built, Claude's plugin comes from elsewhere and only the
 * sign-in or sign-out runs. A built folder without the connection has nothing
 * to sign out of: Claude no longer knows the connection.
 */
export function changeClaudeConnection(action, { claude, pluginFolder, env, execute, report }) {
  const steps = CONNECTION_ACTIONS[action];
  const folderManaged = isBuiltClaudePluginFolder(pluginFolder);
  if (folderManaged && !steps.claudeFolderConnection && !readClaudePluginFolderCloudConnection(pluginFolder)) {
    report('Claude Code: Renku Cloud was not on; nothing to sign out of.');
    return;
  }
  if (folderManaged && steps.claudeFolderConnection) writeFolderConnection(pluginFolder, true);
  const command = claudeCommand(claude, steps.claudeCommand, { env });
  const result = execute(command.executable, command.args, { stdio: 'inherit', env, windowsHide: true });
  if (result.error || result.status !== 0) {
    throw failure(`claude ${steps.claudeCommand.join(' ')} did not complete${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}.`);
  }
  if (folderManaged && !steps.claudeFolderConnection) writeFolderConnection(pluginFolder, false);
  report(action === 'connect' ? 'Claude Code: signed in to Renku Cloud. Start a new session to use it.' : 'Claude Code: signed out of Renku Cloud.');
}

/** Renku's install folder, which holds its Claude plugin folder. */
function installRoot(env) {
  const root = env.RENKU_INSTALL_ROOT;
  if (!root || !path.isAbsolute(root)) throw failure('RENKU_INSTALL_ROOT must name Renku\'s install folder. Run this through renku cloud sign-in or sign-out.');
  return root;
}

export async function changeRenkuCloudConnection(action, {
  env = process.env,
  execute = spawnSync,
  report = console.log,
  createCodex = () => createCodexCli({ env }),
  openAppServer = (codex) => openCodexAppServer(() => codex.startAppServer(homedir())),
  findClaude = () => findClaudeCli({ env, execute }),
} = {}) {
  if (!CONNECTION_ACTIONS[action]) throw failure('Usage: renku-cloud-connection.mjs connect|disconnect');
  const pluginFolder = claudePluginFolderPath(installRoot(env));
  let codex = null;
  try {
    codex = createCodex();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    report('Codex was not found on this computer; skipped.');
  }
  if (codex) {
    await changeCodexConnection(action, { codex, openAppServer: () => openAppServer(codex), execute, report });
  }
  const claude = findClaude();
  if (claude) {
    changeClaudeConnection(action, { claude, pluginFolder, env, execute, report });
  } else {
    report('Claude Code was not found on this computer; skipped.');
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  changeRenkuCloudConnection(process.argv[2]).catch((error) => {
    console.error(error.message.startsWith('INSTALL015') ? error.message : `INSTALL015 ${error.message}`);
    process.exitCode = 1;
  });
}
