import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EARLIER_PLUGIN_REPOSITORY } from '../../../distribution/earlier-plugin-source.mjs';

/** The published plugin's connection file. */
export const PUBLISHED_CONNECTIONS = {
  mcpServers: {
    'renku-cloud': { type: 'http', url: 'https://app.gorenku.com/mcp', headersHelper: 'cat renku-plugin-version.json' },
  },
};

function gitIn(repository) {
  return (args, cwd = repository) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

function writeFile(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

function commit(git, message) {
  git(['add', '.']);
  git(['-c', 'user.name=Renku Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', message]);
}

/**
 * A Git remote in the published plugin's layout (GoRenku/renku-plugin): the
 * marketplace file at the root and the plugin in `renku/`, with Renku's two
 * folders under an install folder that has spaces in its path.
 */
export function claudeMarketplaceFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'renku-marketplace-fixture-'));
  const repository = path.join(root, 'remote');
  const installation = path.join(root, 'installation with spaces');
  const checkout = path.join(installation, 'plugins', 'claude', 'source');
  const folder = path.join(installation, 'plugins', 'claude', 'renku');
  mkdirSync(repository);
  const git = gitIn(repository);
  git(['init', '--initial-branch=main']);
  writeFile(path.join(repository, '.claude-plugin', 'marketplace.json'), { name: 'renku', owner: { name: 'Renku test' }, plugins: [{ name: 'renku', source: './renku' }] });
  writeFile(path.join(repository, '.agents', 'plugins', 'marketplace.json'), { name: 'renku', plugins: [] });
  const release = (version, command) => {
    writeFile(path.join(repository, 'renku', '.claude-plugin', 'plugin.json'), { name: 'renku', version, description: 'Temporary native acceptance fixture.', mcpServers: './claude.mcp.json' });
    writeFile(path.join(repository, 'renku', 'claude.mcp.json'), PUBLISHED_CONNECTIONS);
    writeFile(path.join(repository, 'renku', 'renku-plugin-version.json'), { 'Renku-Plugin-Version': version });
    writeFile(path.join(repository, 'renku', 'skills', command, 'SKILL.md'), `---\nname: ${command}\ndescription: Temporary acceptance skill ${version}.\n---\nReport the fixture version ${version}.\n`);
    commit(git, `Fixture ${version}`);
  };
  release('0.1.0', 'movie-director');
  return { root, repository, installation, checkout, folder, release, git };
}

/**
 * The state Renku v0.1.37 left: a Git clone at Renku's Claude plugin folder
 * whose origin is the earlier source, in that source's layout (the plugin at
 * the clone's root). The clone is made from a local remote, then its origin is
 * pointed at the earlier address, so nothing here reaches the network.
 */
export function earlierClaudeClone(root, folder) {
  const repository = path.join(root, 'earlier-remote');
  mkdirSync(repository);
  const git = gitIn(repository);
  git(['init', '--initial-branch=main']);
  writeFile(path.join(repository, '.claude-plugin', 'marketplace.json'), { name: 'renku', owner: { name: 'Renku test' }, plugins: [{ name: 'renku', source: './' }] });
  writeFile(path.join(repository, '.claude-plugin', 'plugin.json'), { name: 'renku', version: '0.0.9', description: 'Temporary earlier fixture.' });
  writeFile(path.join(repository, 'skills', 'earlier-command', 'SKILL.md'), '---\nname: earlier-command\ndescription: Temporary earlier skill.\n---\nReport the earlier fixture.\n');
  commit(git, 'Earlier fixture');
  mkdirSync(path.dirname(folder), { recursive: true });
  git(['clone', '--quiet', '--', repository, folder], root);
  git(['remote', 'set-url', 'origin', EARLIER_PLUGIN_REPOSITORY], folder);
  return { git };
}
