import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { BusyState } from '../activity/busy-state.js';
import { sandboxError } from './tool-results.js';

/** How long renku_command waits before answering with a run id. */
export const COMMAND_WAIT_MS = 45_000;
/** The most stdout plus stderr a command may return. */
export const COMMAND_OUTPUT_LIMIT = 100_000;

export type CommandRunReport =
  | { status: 'completed'; exitCode: number; stdout: string; stderr: string }
  | { status: 'running'; runId: string };

interface CommandRun {
  runId: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  outputTooLarge: boolean;
  finished: Promise<void>;
}

/** The bundled renku CLI entry, run with this Node executable. */
export function bundledRenkuCli(): string {
  return fileURLToPath(import.meta.resolve('@gorenku/studio-cli'));
}

/**
 * Runs the renku CLI as a child process with an argument list and no shell.
 * Run ids carry this process's boot id, so a run started before a restart is
 * reported as lost rather than unknown.
 */
export class CommandRuns {
  private readonly bootId = randomUUID().slice(0, 8);
  private counter = 0;
  private readonly runs = new Map<string, CommandRun>();

  constructor(private readonly renkuCli: string, private readonly busy: BusyState) {}

  start(args: readonly string[], cwd: string): string {
    const runId = `${this.bootId}-${++this.counter}`;
    const end = this.busy.begin('command');
    const child = spawn(process.execPath, [this.renkuCli, ...args], { cwd, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const run: CommandRun = { runId, stdout: '', stderr: '', exitCode: null, outputTooLarge: false, finished: Promise.resolve() };
    const collect = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      if (run.stdout.length + run.stderr.length + chunk.length > COMMAND_OUTPUT_LIMIT) {
        run.outputTooLarge = true;
        return;
      }
      run[stream] += chunk.toString('utf8');
    };
    child.stdout.on('data', collect('stdout'));
    child.stderr.on('data', collect('stderr'));
    run.finished = new Promise<void>((resolve) => {
      child.once('error', (error) => {
        run.stderr += error.message;
        run.exitCode = 1;
        end();
        resolve();
      });
      child.once('close', (code) => {
        run.exitCode = code ?? 1;
        end();
        resolve();
      });
    });
    this.runs.set(runId, run);
    return runId;
  }

  /** Waits up to the command wait for the run, then reports it as finished or still running. */
  async wait(runId: string, waitMs: number = COMMAND_WAIT_MS): Promise<CommandRunReport> {
    const run = this.lookup(runId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'waiting'>((resolve) => {
      timer = setTimeout(() => resolve('waiting'), waitMs);
    });
    const outcome = await Promise.race([run.finished.then(() => 'done' as const), timedOut]);
    clearTimeout(timer);
    if (outcome === 'waiting') {
      return { status: 'running', runId };
    }
    this.runs.delete(runId);
    if (run.outputTooLarge) {
      throw sandboxError(
        'SANDBOX_COMMAND_OUTPUT_TOO_LARGE',
        `The command finished with exit code ${run.exitCode}, but its output is over ${COMMAND_OUTPUT_LIMIT} characters.`,
        'Run a narrower command: filter with the command\'s own flags, or read one item at a time.'
      );
    }
    return { status: 'completed', exitCode: run.exitCode ?? 1, stdout: run.stdout, stderr: run.stderr };
  }

  private lookup(runId: string): CommandRun {
    const run = this.runs.get(runId);
    if (run) {
      return run;
    }
    if (!runId.startsWith(`${this.bootId}-`)) {
      throw sandboxError('SANDBOX_COMMAND_RUN_LOST', `Run ${runId} was lost because the sandbox restarted while it ran.`, 'Check the project state, then run the command again if it did not finish.');
    }
    throw sandboxError('SANDBOX_COMMAND_RUN_NOT_FOUND', `There is no run ${runId}; its result may already have been returned.`);
  }
}
