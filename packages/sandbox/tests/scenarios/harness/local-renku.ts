import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The renku program scenarios run, with the fictional acme provider composed in. */
export const RENKU_TEST_CLI = fileURLToPath(new URL('./renku-test-cli.mjs', import.meta.url));

export interface LocalRenkuResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * The environment that makes `homeDir` a person's whole Renku install: config,
 * state and the current project. XDG variables are pinned so a developer's own
 * settings never leak into a scenario.
 */
export function renkuHomeEnvironment(homeDir: string): Record<string, string> {
  return {
    HOME: homeDir,
    XDG_CONFIG_HOME: path.join(homeDir, '.config'),
    XDG_STATE_HOME: path.join(homeDir, '.local', 'state'),
    RENKU_TELEMETRY_DISABLED: '1',
  };
}

/** Runs renku the local way: a child process for the person whose home is `homeDir`, in `cwd`. */
export async function runLocalRenku(homeDir: string, args: readonly string[], cwd: string): Promise<LocalRenkuResult> {
  const child = spawn(process.execPath, [RENKU_TEST_CLI, ...args], {
    cwd,
    shell: false,
    env: { ...process.env, ...renkuHomeEnvironment(homeDir) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => {
    stdout += chunk.toString('utf8');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  const exitCode = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
  return { exitCode, stdout, stderr };
}

/** Runs renku the local way with its answer redirected to `file`, as `renku ... > file` does, and returns the exit code. */
export async function runLocalRenkuToFile(homeDir: string, args: readonly string[], cwd: string, file: string): Promise<number> {
  const output = await fs.open(file, 'w');
  try {
    const child = spawn(process.execPath, [RENKU_TEST_CLI, ...args], {
      cwd,
      shell: false,
      env: { ...process.env, ...renkuHomeEnvironment(homeDir) },
      stdio: ['ignore', output.fd, 'ignore'],
    });
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? 1));
    });
  } finally {
    await output.close();
  }
}

/** Runs renku the local way and returns its JSON answer; any failure stops the scenario with renku's own message. */
export async function runLocalRenkuJson<T>(homeDir: string, args: readonly string[], cwd: string): Promise<T> {
  const result = await runLocalRenku(homeDir, [...args, '--json'], cwd);
  if (result.exitCode !== 0) {
    throw new Error(`renku ${args.join(' ')} exited with ${result.exitCode}: ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout) as T;
}
