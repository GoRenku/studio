import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import type { RenkuAiApp } from '@gorenku/studio-core/server';
import type { BusyState } from '../activity/busy-state.js';
import type { CommandBatchReport, CommandResult } from './command-batch.js';
import { sandboxError } from './tool-results.js';

/** How long renku_command waits for a batch before answering with a run id. */
export const COMMAND_WAIT_MS = 45_000;

/** The name Codex gives itself at initialize. */
const CODEX_CLIENT_NAME = 'codex-mcp-client';

/** The AI app a session's commands run for, from the client name the session gave at initialize. */
export function aiAppOfClient(clientName: string | undefined): RenkuAiApp {
  return clientName === CODEX_CLIENT_NAME ? 'codex' : 'other';
}

export interface CommandRunsOptions {
  /** How long a call waits for its batch before answering with a run id; the default is COMMAND_WAIT_MS. */
  waitMs?: number;
}

/** Where one output stream of a command may go. */
export interface OutputStreamPlan {
  /** Characters that may still come back inline. */
  inlineCharacters: number;
  /** The answer file the stream goes to once it passes inlineCharacters; null when there is nowhere to keep it. */
  answerFile: string | null;
  /** Stream to the answer file from the start, even when the output would fit inline. */
  saveAnswer: boolean;
}

export interface CommandOutputPlan {
  stdout: OutputStreamPlan;
  /** Characters of stderr that may still come back inline. */
  stderrCharacters: number;
}

/** One output stream of a finished command: inline text, saved to the answer file, or over its inline limit with nowhere to go. */
export type CollectedOutput =
  | { kind: 'inline'; text: string }
  | { kind: 'saved'; characters: number }
  | { kind: 'overLimit'; characters: number };

export interface CommandOutput {
  exitCode: number;
  stdout: CollectedOutput;
  stderr: CollectedOutput;
}

/** Who one command runs for, and how what it prints is shown while it runs. */
export interface CommandRunContext {
  /** The AI app of the session that sent the command; the command reads it as RENKU_AI_APP. */
  aiApp: RenkuAiApp;
  /** Called as the command starts, with a way to read what it has printed so far. */
  onStarted?(printed: () => string | null): void;
}

/** What a batch's body is given: its run id, and ways to show the command running and count the ones finished. */
export interface BatchProgress {
  runId: string;
  commandStarted(index: number, printed: () => string | null): void;
  commandFinished(): void;
}

interface BatchRun {
  total: number;
  finished: number;
  running: { index: number; printed: () => string | null } | null;
  outcome: { results: CommandResult[] } | { error: unknown } | null;
  settled: Promise<void>;
}

/** The bundled renku CLI entry, run with this Node executable. */
export function bundledRenkuCli(): string {
  return fileURLToPath(import.meta.resolve('@gorenku/studio-cli'));
}

/**
 * Runs renku_command batches. A whole batch is one run, under one run id; its
 * commands run one at a time as child processes of the renku CLI, with an
 * argument list and no shell. Run ids carry this process's boot id, so a run
 * started before a restart is reported as lost rather than unknown.
 */
export class CommandRuns {
  private readonly bootId = randomUUID().slice(0, 8);
  private counter = 0;
  private readonly runs = new Map<string, BatchRun>();
  private readonly waitMs: number;

  constructor(private readonly renkuCli: string, private readonly busy: BusyState, options: CommandRunsOptions = {}) {
    this.waitMs = options.waitMs ?? COMMAND_WAIT_MS;
  }

  /** Starts a batch of `total` commands; `body` runs them in order. The batch is busy work until the body ends. */
  startBatch(total: number, body: (progress: BatchProgress) => Promise<CommandResult[]>): string {
    const runId = `${this.bootId}-${++this.counter}`;
    const end = this.busy.begin('command');
    const run: BatchRun = { total, finished: 0, running: null, outcome: null, settled: Promise.resolve() };
    const progress: BatchProgress = {
      runId,
      commandStarted: (index, printed) => { run.running = { index, printed }; },
      commandFinished: () => { run.finished += 1; run.running = null; },
    };
    run.settled = body(progress)
      .then((results) => { run.outcome = { results }; }, (error: unknown) => { run.outcome = { error }; })
      .finally(end);
    this.runs.set(runId, run);
    return runId;
  }

  /** Waits up to the command wait for the batch, then reports it as completed or still running. */
  async wait(runId: string): Promise<CommandBatchReport> {
    const run = this.lookup(runId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'waiting'>((resolve) => {
      timer = setTimeout(() => resolve('waiting'), this.waitMs);
    });
    const state = await Promise.race([run.settled.then(() => 'done' as const), timedOut]);
    clearTimeout(timer);
    if (state === 'waiting' || !run.outcome) {
      return { status: 'running', runId, finished: run.finished, total: run.total, ...runningCommandOutput(run) };
    }
    this.runs.delete(runId);
    if ('error' in run.outcome) {
      throw run.outcome.error;
    }
    return { status: 'completed', results: run.outcome.results };
  }

  /** Runs one renku command in `cwd` for the context's AI app, collecting its output as the plan says. */
  async runCommand(args: readonly string[], cwd: string, plan: CommandOutputPlan, context: CommandRunContext): Promise<CommandOutput> {
    const child = spawn(process.execPath, [this.renkuCli, ...args], {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, RENKU_AI_APP: context.aiApp },
    });
    const stdout = new OutputCollector(plan.stdout, child.stdout);
    context.onStarted?.(() => stdout.printed());
    const stderr = new OutputCollector({ inlineCharacters: plan.stderrCharacters, answerFile: null, saveAnswer: false }, child.stderr);
    child.stdout.on('data', (chunk: Buffer) => stdout.add(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.add(chunk));
    const exitCode = await new Promise<number>((resolve) => {
      child.once('error', (error) => {
        stderr.add(Buffer.from(error.message, 'utf8'));
        resolve(1);
      });
      child.once('close', (code) => resolve(code ?? 1));
    });
    return { exitCode, stdout: await stdout.finish(), stderr: await stderr.finish() };
  }

  private lookup(runId: string): BatchRun {
    const run = this.runs.get(runId);
    if (run) {
      return run;
    }
    if (!runId.startsWith(`${this.bootId}-`)) {
      throw sandboxError('SANDBOX_COMMAND_RUN_LOST', `Run ${runId} was lost because the sandbox restarted while it ran.`, 'Check the project state, then run the commands again if they did not finish.');
    }
    throw sandboxError('SANDBOX_COMMAND_RUN_NOT_FOUND', `There is no run ${runId}; its result may already have been returned.`);
  }
}

/** What the command now running has printed, for a running report; nothing once its output goes to a file. */
function runningCommandOutput(run: BatchRun): Pick<Extract<CommandBatchReport, { status: 'running' }>, 'runningCommand'> {
  const stdout = run.running?.printed();
  return run.running && stdout ? { runningCommand: { index: run.running.index, stdout } } : {};
}

/**
 * Keeps an output stream in memory while it fits its inline limit. Past the
 * limit, or from the start when saving, the exact bytes stream to the answer
 * file instead; with no answer file, the rest is dropped and only counted.
 */
class OutputCollector {
  private readonly decoder = new StringDecoder('utf8');
  private chunks: Buffer[] = [];
  private characters = 0;
  private file: WriteStream | null = null;
  private fileError: Error | null = null;
  private overLimit = false;

  constructor(private readonly plan: OutputStreamPlan, private readonly source: Readable) {
    if (plan.saveAnswer && plan.answerFile) {
      this.openFile(plan.answerFile);
    }
  }

  add(chunk: Buffer): void {
    this.characters += this.decoder.write(chunk).length;
    if (this.file) {
      this.write(chunk);
      return;
    }
    if (this.overLimit) {
      return;
    }
    this.chunks.push(chunk);
    if (this.characters <= this.plan.inlineCharacters) {
      return;
    }
    if (!this.plan.answerFile) {
      this.overLimit = true;
      this.chunks = [];
      return;
    }
    this.openFile(this.plan.answerFile);
    for (const buffered of this.chunks.splice(0)) {
      this.write(buffered);
    }
  }

  /** The text kept so far, while the stream is still inline. */
  printed(): string | null {
    return this.file || this.overLimit ? null : Buffer.concat(this.chunks).toString('utf8');
  }

  async finish(): Promise<CollectedOutput> {
    this.characters += this.decoder.end().length;
    if (this.file) {
      await closeFile(this.file);
      if (this.fileError) {
        throw sandboxError('SANDBOX_COMMAND_ANSWER_NOT_SAVED', `The answer could not be saved: ${this.fileError.message}`);
      }
      return { kind: 'saved', characters: this.characters };
    }
    if (this.overLimit) {
      return { kind: 'overLimit', characters: this.characters };
    }
    return { kind: 'inline', text: Buffer.concat(this.chunks).toString('utf8') };
  }

  private openFile(file: string): void {
    mkdirSync(path.dirname(file), { recursive: true });
    this.file = createWriteStream(file);
    this.file.on('error', (error) => {
      this.fileError = error;
      this.source.resume();
    });
  }

  /** Writes one chunk, pausing the command's output while the file catches up. */
  private write(chunk: Buffer): void {
    if (this.fileError || this.file!.write(chunk)) {
      return;
    }
    this.source.pause();
    this.file!.once('drain', () => this.source.resume());
  }
}

function closeFile(file: WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (file.destroyed) {
      resolve();
      return;
    }
    file.end(() => resolve());
  });
}
