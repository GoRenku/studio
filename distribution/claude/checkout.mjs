import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** The folder of the plugin inside the published marketplace, `renku/` beside `.claude-plugin/marketplace.json`. */
export const CLAUDE_PLUGIN_DIRECTORY = 'renku';

/** `<install folder>/plugins/claude/source`, the clean clone beside the folder Claude reads. */
export function claudePluginSourcePath(pluginFolder) {
  return path.join(path.dirname(pluginFolder), 'source');
}

/** Reads the clone's plugin manifest without updating the clone. */
export function readClaudeMarketplaceCheckout(directory) {
  const manifest = JSON.parse(readFileSync(path.join(directory, CLAUDE_PLUGIN_DIRECTORY, '.claude-plugin', 'plugin.json'), 'utf8'));
  if (manifest.name !== 'renku' || typeof manifest.version !== 'string' || !manifest.version) throw new Error(`Claude marketplace checkout ${directory} is missing the versioned Renku plugin manifest.`);
  return { directory: realpathSync(directory), version: manifest.version, manifest };
}

export function prepareClaudeMarketplaceCheckout(directory, {
  execute = spawnSync,
  env = process.env,
  repository = 'https://github.com/GoRenku/renku-plugin.git',
} = {}) {
  if (!directory || !path.isAbsolute(directory)) throw new Error('Claude marketplace directory must be an absolute path inside the Renku installation.');
  const git = (args) => {
    const result = execute('git', args, { encoding: 'utf8', timeout: 180000, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`Cannot prepare Claude marketplace at ${directory}: git ${args[0]} failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    return result.stdout.trim();
  };
  if (!existsSync(directory)) {
    mkdirSync(path.dirname(directory), { recursive: true });
    git(['clone', '--', repository, directory]);
  } else {
    if (!existsSync(path.join(directory, '.git'))) throw new Error(`Claude marketplace path ${directory} is not a Git checkout. Existing files were preserved.`);
    const root = git(['-C', directory, 'rev-parse', '--show-toplevel']);
    // The native form expands Windows short names, as Git's answer does.
    if (realpathSync.native(root) !== realpathSync.native(directory)) throw new Error(`Claude marketplace path ${directory} is not the checkout root. Existing files were preserved.`);
    if (git(['-C', directory, 'remote', 'get-url', 'origin']) !== repository) throw new Error(`Claude marketplace checkout ${directory} has a different origin. Existing files were preserved.`);
    if (git(['-C', directory, 'status', '--porcelain'])) throw new Error(`Claude marketplace checkout ${directory} has local changes. Preserve or resolve them before rerunning setup.`);
    git(['-C', directory, 'fetch', 'origin', 'HEAD']);
    // Refuse local commits, including an ahead-only checkout; never reset user work.
    if (git(['-C', directory, 'rev-list', '--max-count=1', 'HEAD', '--not', 'FETCH_HEAD'])) throw new Error(`Claude marketplace checkout ${directory} has commits outside the remote default branch. Preserve or resolve them before rerunning setup.`);
    git(['-C', directory, 'merge', '--ff-only', 'FETCH_HEAD']);
  }
  return readClaudeMarketplaceCheckout(directory);
}
