import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { CommandResult, PlacedCommand, ProjectCommandGroup, ProjectCommandGroupReport } from '../commands/command-batch.js';
import { commandNotStarted, skippedCommand } from '../commands/command-failure.js';
import { projectCommandFiles, writeCommandFiles } from '../commands/command-files.js';
import { BatchOutputs } from '../commands/command-outputs.js';
import { runCommandInProcess } from '../commands/in-process-command.js';
import type { ProjectRuntime } from './project-runtime.js';

/** What running commands needs of a Project object's runtime. */
export type ProjectCommandsRuntime = Pick<ProjectRuntime, 'databaseHost' | 'coreHost' | 'librarySummary' | 'pendingUploads' | 'fileLinks'>;

/**
 * The renku commands a batch runs in this Project's object, in process: the
 * uploads that have arrived are placed first; each command's inline files
 * are written through the Project's file store just before it runs; a big
 * or saved answer is kept under tmp/answers/ and linked. After the group,
 * the account's library summary of the Project is brought up to date.
 */
export class ProjectCommands {
  readonly #runtime: ProjectCommandsRuntime;
  readonly #running = new Map<string, { index: number; printed: () => string }>();

  constructor(runtime: ProjectCommandsRuntime) {
    this.#runtime = runtime;
  }

  async run(group: ProjectCommandGroup): Promise<ProjectCommandGroupReport> {
    await this.#runtime.pendingUploads.placeArrived();
    const outputs = new BatchOutputs(group.budgets, group.saveAnswers);
    const results: CommandResult[] = [];
    let stopped = false;
    try {
      for (const command of group.commands) {
        const result: CommandResult = stopped ? skippedCommand(command) : await this.#runCommand(group, command, outputs);
        results.push(result);
        stopped ||= result.outcome === 'failed' && group.onFailure === 'stop';
      }
    } finally {
      this.#running.delete(group.runId);
      await this.#runtime.librarySummary.reportIfChanged();
    }
    return { results, budgets: outputs.budgets };
  }

  /** What the command of `runId` now running here has printed so far. */
  runningOutput(runId: string): { index: number; stdout: string } | null {
    const running = this.#running.get(runId);
    return running ? { index: running.index, stdout: running.printed() } : null;
  }

  async #runCommand(group: ProjectCommandGroup, command: PlacedCommand, outputs: BatchOutputs): Promise<CommandResult> {
    const files = this.#runtime.databaseHost.files;
    try {
      await writeCommandFiles(files, command.files ?? {});
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      return commandNotStarted(command, error);
    }
    const output = await runCommandInProcess({
      args: command.args,
      coreHost: this.#runtime.coreHost,
      aiApp: group.aiApp,
      commandFiles: projectCommandFiles(files),
      providerInputLinks: this.#runtime.fileLinks.providerInputIssuer(),
    }, (printed) => this.#running.set(group.runId, { index: command.index, printed }));
    this.#running.delete(group.runId);
    return {
      index: command.index,
      args: command.args,
      outcome: output.exitCode === 0 ? 'succeeded' : 'failed',
      exitCode: output.exitCode,
      ...(await outputs.settle({ runId: group.runId, index: command.index, output, answers: this.#runtime.fileLinks.answerFiles() })),
    };
  }
}
