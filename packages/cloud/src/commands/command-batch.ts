import type { RenkuAiApp } from '@gorenku/studio-core/server';
import type { RenkuCommandTarget } from '@gorenku/studio-cli/runtime-composition';

/** How long renku_command waits for a batch before answering with a run id. */
export const COMMAND_WAIT_MS = 45_000;
/** Characters of answers a batch returns inline; answers past this come back as files. */
export const ANSWERS_INLINE_BUDGET = 100_000;
/** Characters of error output a batch returns inline, across all its commands. */
export const ERRORS_INLINE_LIMIT = 100_000;
/** Where saved answers live in a Project: one folder per batch run, one file per command. */
export const ANSWERS_FOLDER = 'tmp/answers';

/** One renku command in a batch: its arguments and the text files it reads, at paths under tmp/. */
export interface BatchCommand {
  args: string[];
  files?: Record<string, string>;
}

/** A command with its place in the batch. */
export interface PlacedCommand extends BatchCommand {
  index: number;
}

/** A command's answer saved as a file, with a one-hour download link to it. */
export interface CommandAnswer {
  path: string;
  url: string;
  expiresAt: string;
  characters: number;
}

export interface CommandResult {
  index: number;
  args: string[];
  outcome: 'succeeded' | 'failed' | 'skipped';
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  answer?: CommandAnswer;
}

export type CommandBatchReport =
  | { status: 'completed'; results: CommandResult[] }
  | { status: 'running'; runId: string; finished: number; total: number;
      /** What the command now running has printed so far, such as a link it hands out before a long wait. */
      runningCommand?: { index: number; stdout: string } };

/** Consecutive commands of a batch that need the same place to run, as the CLI reads them. */
export interface CommandGroup {
  target: RenkuCommandTarget;
  commands: PlacedCommand[];
}

/** A checked renku_command batch, its commands grouped by where they run. */
export interface CommandBatchPlan {
  groups: CommandGroup[];
  total: number;
  /** After a failed command, skip the rest ('stop') or run them anyway ('continue'). */
  onFailure: 'stop' | 'continue';
  /** Save every answer as a file, not only the ones past the inline budget. */
  saveAnswers: boolean;
  /** The AI app of the MCP session that sent the batch; every command runs for it. */
  aiApp: RenkuAiApp;
}

/** The characters still left for inline answers and inline error output in a batch. */
export interface OutputBudgets {
  answerCharacters: number;
  errorCharacters: number;
}

/** What a Project object runs for a batch: its commands of one group, the batch's rules and what is left of its budgets. */
export interface ProjectCommandGroup {
  runId: string;
  commands: PlacedCommand[];
  onFailure: CommandBatchPlan['onFailure'];
  saveAnswers: boolean;
  aiApp: RenkuAiApp;
  budgets: OutputBudgets;
}

export interface ProjectCommandGroupReport {
  results: CommandResult[];
  budgets: OutputBudgets;
}
