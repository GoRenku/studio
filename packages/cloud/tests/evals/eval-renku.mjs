// renku on the eval person's computer, run the way a person runs it: a child
// process with its own home folder, in a working folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StructuredError } from '@gorenku/studio-diagnostics';

const RENKU_EVAL_CLI = fileURLToPath(new URL('./renku-eval-cli.mjs', import.meta.url));

/**
 * The environment that makes `homeDir` a person's whole Renku install: config,
 * state and the current Project. XDG variables are pinned so a developer's own
 * settings never reach an eval.
 */
export function renkuHomeEnvironment(homeDir) {
  return {
    HOME: homeDir,
    XDG_CONFIG_HOME: path.join(homeDir, '.config'),
    XDG_STATE_HOME: path.join(homeDir, '.local', 'state'),
    RENKU_TELEMETRY_DISABLED: '1',
  };
}

/** Runs renku for the person whose home is `homeDir`, in `cwd`; answers `{ exitCode, stdout, stderr }`. */
export async function runLocalRenku(homeDir, args, cwd) {
  const child = spawn(process.execPath, [RENKU_EVAL_CLI, ...args], {
    cwd,
    env: { ...process.env, ...renkuHomeEnvironment(homeDir) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk.toString('utf8')));
  child.stderr.on('data', (chunk) => (stderr += chunk.toString('utf8')));
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
  return { exitCode, stdout, stderr };
}

/** Runs renku with --json and answers its parsed answer; a failed command fails with renku's own error. */
export async function runLocalRenkuJson(homeDir, args, cwd) {
  const result = await runLocalRenku(homeDir, [...args, '--json'], cwd);
  if (result.exitCode !== 0) {
    throw new StructuredError({
      code: 'CLOUD_EVAL_RENKU_FAILED',
      message: `renku ${args.join(' ')} exited with ${result.exitCode}: ${(result.stderr || result.stdout).trim().slice(0, 2000)}`,
    });
  }
  return JSON.parse(result.stdout);
}

/** A person's Renku install in `homeDir` whose Project Library is `library`, made with `renku init`. */
export async function initRenkuHome(homeDir, library) {
  await fs.mkdir(homeDir, { recursive: true });
  await fs.mkdir(library, { recursive: true });
  await runLocalRenkuJson(homeDir, ['init', library], homeDir);
}
