import { resolveRenkuStorageRoot, type RenkuAiApp } from '@gorenku/studio-core/server';
import { readRenkuInvocation } from '@gorenku/studio-cli/runtime-composition';
import { createDiagnosticError, isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { ANSWERS_INLINE_BUDGET, answerFile, linkCommandAnswer, type CommandAnswer } from './command-answers.js';
import { checkBatchFiles, writeCommandFiles } from './command-files.js';
import type { BatchProgress, CollectedOutput, CommandRuns } from './command-runs.js';
import type { DownloadLinkDependencies } from './download-links.js';
import { pullPendingUploads } from './pending-uploads.js';
import { projectId, resolveToolProject, type ToolProject } from './project-context.js';
import { refusedCommandUseFor } from './refused-commands.js';
import { sandboxError, toolFailure } from './tool-results.js';

/** Characters of error output a batch returns inline, across all its commands. */
export const ERRORS_INLINE_LIMIT = 100_000;

/** One renku command in a batch: its arguments and the text files it reads, at paths under tmp/. */
export interface BatchCommand {
  args: string[];
  files?: Record<string, string>;
}

export interface CommandBatch {
  commands: BatchCommand[];
  /** After a failed command, skip the rest ('stop') or run them anyway ('continue'). */
  onFailure: 'stop' | 'continue';
  /** Save every answer as a file, not only the ones past the inline budget. */
  saveAnswers: boolean;
  /** The AI app of the session that sent the batch; every command reads it as RENKU_AI_APP. */
  aiApp: RenkuAiApp;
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

export interface CommandBatchDependencies extends DownloadLinkDependencies {
  runs: CommandRuns;
}

/**
 * Runs a renku_command batch: every command is checked against the refusals
 * and the inline files are checked before any command runs; finished uploads
 * are pulled in once; then the commands run in order as one run.
 */
export async function runCommandBatch(deps: CommandBatchDependencies, batch: CommandBatch): Promise<CommandBatchReport> {
  refuseUnavailableCommands(batch.commands);
  checkBatchFiles(batch.commands.map((command) => command.files ?? {}));
  await pullPendingUploads(deps.links);
  const runId = deps.runs.startBatch(batch.commands.length, (progress) => new BatchExecution(deps, batch, progress).run());
  return await deps.runs.wait(runId);
}

function refuseUnavailableCommands(commands: readonly BatchCommand[]): void {
  const refused = commands.flatMap((command, index) => {
    const use = refusedCommandUseFor(command.args);
    return use ? [{ index, use }] : [];
  });
  if (refused.length === 0) {
    return;
  }
  const named = refused.map(({ index, use }) => `commands[${index}] (${use.name})`).join(', ');
  throw new StructuredError({
    code: 'SANDBOX_COMMAND_NOT_AVAILABLE',
    message: `${named} ${refused.length === 1 ? 'is' : 'are'} not available in Renku Cloud, so no command in this batch ran.`,
    issues: refused.map(({ index, use }) => createDiagnosticError('SANDBOX_COMMAND_NOT_AVAILABLE', `${use.name} is not available in Renku Cloud.`, { path: ['commands', String(index), 'args'] }, use.reason)),
    suggestion: refused[0]!.use.reason,
  });
}

/** Where one command runs: its project (none for library-wide commands) and its working folder. */
interface CommandPlace {
  project: ToolProject | null;
  cwd: string;
}

/** One batch run: the commands in order, the inline budgets they share, and the stop rule. */
class BatchExecution {
  private answerCharactersLeft = ANSWERS_INLINE_BUDGET;
  private errorCharactersLeft = ERRORS_INLINE_LIMIT;
  private readonly projectIds = new Map<string, Promise<string>>();

  constructor(private readonly deps: CommandBatchDependencies, private readonly batch: CommandBatch, private readonly progress: BatchProgress) {}

  async run(): Promise<CommandResult[]> {
    const results: CommandResult[] = [];
    let stopped = false;
    for (const [index, command] of this.batch.commands.entries()) {
      const result: CommandResult = stopped ? { index, args: command.args, outcome: 'skipped' } : await this.runCommand(index, command);
      results.push(result);
      this.progress.commandFinished();
      stopped ||= result.outcome === 'failed' && this.batch.onFailure === 'stop';
    }
    return results;
  }

  private async runCommand(index: number, command: BatchCommand): Promise<CommandResult> {
    let place: CommandPlace;
    try {
      place = await this.prepare(command);
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      // The command never started, so it has no exit code; the reason is its error output.
      return { index, args: command.args, outcome: 'failed', stderr: JSON.stringify({ error: toolFailure(error) }) };
    }
    const output = await this.deps.runs.runCommand(command.args, place.cwd, {
      stdout: {
        inlineCharacters: this.answerCharactersLeft,
        answerFile: place.project ? answerFile(place.project, this.progress.runId, index) : null,
        saveAnswer: this.batch.saveAnswers,
      },
      stderrCharacters: this.errorCharactersLeft,
    }, {
      aiApp: this.batch.aiApp,
      onStarted: (printed) => this.progress.commandStarted(index, printed),
    });
    const stderr = this.inlineErrors(index, output.stderr);
    return {
      index,
      args: command.args,
      outcome: output.exitCode === 0 ? 'succeeded' : 'failed',
      exitCode: output.exitCode,
      ...(await this.answer(index, place.project, output.stdout)),
      stderr,
    };
  }

  /** Resolves the command's project as it is now, since an earlier command may have opened another, and writes its files. */
  private async prepare(command: BatchCommand): Promise<CommandPlace> {
    const project = await resolveToolProject(readRenkuInvocation(command.args).projectName);
    const files = command.files ?? {};
    if (Object.keys(files).length > 0) {
      if (!project) {
        throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', 'Inline files need a project.', 'Open one with ["project", "open", "<name>"] or pass --project.');
      }
      await writeCommandFiles(project, files);
    }
    if (this.batch.saveAnswers && !project) {
      throw sandboxError('SANDBOX_PROJECT_REQUIRED', 'Saved answers are kept in a project, and this command has none.', 'Open one with ["project", "open", "<name>"] or pass --project.');
    }
    return { project, cwd: project?.projectFolder ?? (await resolveRenkuStorageRoot()) };
  }

  private async answer(index: number, project: ToolProject | null, stdout: CollectedOutput): Promise<Pick<CommandResult, 'stdout' | 'answer'>> {
    if (stdout.kind === 'inline') {
      this.answerCharactersLeft -= stdout.text.length;
      return { stdout: stdout.text };
    }
    if (stdout.kind === 'saved' && project) {
      return { answer: await linkCommandAnswer(this.deps, project, await this.projectId(project), this.progress.runId, index, stdout.characters) };
    }
    throw sandboxError(
      'SANDBOX_COMMAND_OUTPUT_TOO_LARGE',
      `commands[${index}] finished, but its answer of ${stdout.characters} characters is over the ${this.answerCharactersLeft} characters left of the batch's inline budget, and it has no project to save the answer in.`,
      'Open a project with ["project", "open", "<name>"] or pass --project, so a big answer comes back as a file; or run a narrower command.'
    );
  }

  private inlineErrors(index: number, stderr: CollectedOutput): string {
    if (stderr.kind !== 'inline') {
      throw sandboxError(
        'SANDBOX_COMMAND_OUTPUT_TOO_LARGE',
        `commands[${index}] wrote ${stderr.characters} characters of errors, over the ${this.errorCharactersLeft} characters left for the batch's error output.`,
        'Send fewer commands in one batch, or run a narrower command.'
      );
    }
    this.errorCharactersLeft -= stderr.text.length;
    return stderr.text;
  }

  private projectId(project: ToolProject): Promise<string> {
    const known = this.projectIds.get(project.projectName);
    if (known) {
      return known;
    }
    const id = projectId(project);
    this.projectIds.set(project.projectName, id);
    return id;
  }
}
