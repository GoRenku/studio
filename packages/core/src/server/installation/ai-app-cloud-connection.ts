import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { readRenkuInstallation } from './installation-paths.js';

type AiAppCloudConnectionAction = 'connect' | 'disconnect';

/**
 * Connects Renku Cloud in the AI apps on this computer: switches it on in
 * Codex's Renku plugin and opens Codex's and Claude Code's Renku Cloud sign-in
 * in the browser (plan 0269). The installed product's setup owns the apps, so
 * this hands off to its `distribution/renku-cloud-connection.mjs`, in the open:
 * the person sees each sign-in step. The install folder goes along, since it
 * holds Renku's Claude plugin folder (plan 0272).
 */
export function connectAiAppsToRenkuCloud(): void {
  changeAiAppCloudConnection('connect');
}

/** Signs Codex and Claude Code out of Renku Cloud and switches it off in Codex's Renku plugin. */
export function disconnectAiAppsFromRenkuCloud(): void {
  changeAiAppCloudConnection('disconnect');
}

function changeAiAppCloudConnection(action: AiAppCloudConnectionAction): void {
  const verb = action === 'connect' ? 'connected to' : 'disconnected from';
  let installation: ReturnType<typeof readRenkuInstallation>;
  try {
    installation = readRenkuInstallation(process.execPath, process.platform);
  } catch {
    throw new StructuredError({
      code: 'CORE_CLOUD_AI_APP_CONNECTION_FAILED',
      message: `Codex and Claude Code were not ${verb} Renku Cloud: Renku could not find its installed setup files.`,
      suggestion: 'Install Renku from https://gorenku.com/download/ and run this command from that installation. In a development checkout, use `pnpm codex:dev` in studio-skills and `/mcp` in Claude Code.',
    });
  }
  const script = path.join(installation.productRoot, 'distribution', 'renku-cloud-connection.mjs');
  // The setup's lines go to stderr, so a command's --json answer on stdout stays one document.
  const result = spawnSync(process.execPath, [script, action], {
    stdio: ['inherit', process.stderr, 'inherit'],
    env: { ...process.env, RENKU_INSTALL_ROOT: installation.installRoot },
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new StructuredError({
      code: 'CORE_CLOUD_AI_APP_CONNECTION_FAILED',
      message: `Codex and Claude Code were not ${verb} Renku Cloud.`,
      suggestion: result.error
        ? `Could not start Renku's setup: ${result.error.message}`
        : 'Review the INSTALL015 message above, then run the same command again.',
    });
  }
}
