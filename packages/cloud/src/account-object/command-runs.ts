import { StructuredError } from '@gorenku/studio-diagnostics';
import { ANSWERS_INLINE_BUDGET, COMMAND_WAIT_MS, type CommandBatchReport, type CommandResult } from '../commands/command-batch.js';

/** What the command now running has printed so far, wherever it runs. */
export type RunningOutput = () => Promise<{ index: number; stdout: string } | null>;

/** What a batch's body is given: its run id, and ways to show the command running and count the commands finished. */
export interface BatchProgress {
  runId: string;
  running(output: RunningOutput | null): void;
  finished(count: number): void;
}

interface BatchRun {
  total: number;
  finished: number;
  running: RunningOutput | null;
  outcome: { results: CommandResult[] } | { error: unknown } | null;
  settled: Promise<void>;
}

/**
 * The renku_command batches of one account. A whole batch is one run under
 * one run id, kept in the AccountObject while it runs, so a call that waited
 * 45 seconds and answered with the run id can be followed by calls that wait
 * again. Run ids carry this object's start id, so a run the object lost
 * when it restarted is reported as lost rather than unknown.
 */
export class CommandRuns {
  readonly #startId = crypto.randomUUID().slice(0, 8);
  #counter = 0;
  readonly #runs = new Map<string, BatchRun>();
  readonly #waitMs: number;

  constructor(options: { waitMs?: number } = {}) {
    this.#waitMs = options.waitMs ?? COMMAND_WAIT_MS;
  }

  /** Starts a batch of `total` commands; `body` runs them in order. */
  start(total: number, body: (progress: BatchProgress) => Promise<CommandResult[]>): string {
    const runId = `${this.#startId}-${++this.#counter}`;
    const run: BatchRun = { total, finished: 0, running: null, outcome: null, settled: Promise.resolve() };
    const progress: BatchProgress = {
      runId,
      running: (output) => void (run.running = output),
      finished: (count) => void (run.finished += count),
    };
    run.settled = body(progress).then(
      (results) => void (run.outcome = { results }),
      (error: unknown) => void (run.outcome = { error }),
    );
    this.#runs.set(runId, run);
    return runId;
  }

  /** Waits up to the command wait for the batch, then reports it as completed or still running. */
  async wait(runId: string): Promise<CommandBatchReport> {
    const run = this.#lookup(runId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'waiting'>((resolve) => {
      timer = setTimeout(() => resolve('waiting'), this.#waitMs);
    });
    const state = await Promise.race([run.settled.then(() => 'done' as const), timedOut]);
    clearTimeout(timer);
    if (state === 'waiting' || !run.outcome) {
      return { status: 'running', runId, finished: run.finished, total: run.total, ...(await runningCommand(run)) };
    }
    this.#runs.delete(runId);
    if ('error' in run.outcome) throw run.outcome.error;
    return { status: 'completed', results: run.outcome.results };
  }

  #lookup(runId: string): BatchRun {
    const run = this.#runs.get(runId);
    if (run) return run;
    if (!runId.startsWith(`${this.#startId}-`)) {
      throw new StructuredError({
        code: 'CLOUD_COMMAND_RUN_LOST',
        message: `Run ${runId} was lost because Renku Cloud restarted while it ran.`,
        suggestion: 'Check the project state, then run the commands again if they did not finish.',
      });
    }
    throw new StructuredError({ code: 'CLOUD_COMMAND_RUN_NOT_FOUND', message: `There is no run ${runId}; its result may already have been returned.` });
  }
}

/** What the command now running has printed, for a running report; nothing before it prints, or once it is too much to show inline. */
async function runningCommand(run: BatchRun): Promise<Pick<Extract<CommandBatchReport, { status: 'running' }>, 'runningCommand'>> {
  const output = await run.running?.();
  return output && output.stdout && output.stdout.length <= ANSWERS_INLINE_BUDGET ? { runningCommand: output } : {};
}
