import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { CommandFiles } from '@gorenku/studio-cli/runtime-composition';
import {
  ANSWERS_INLINE_BUDGET,
  ERRORS_INLINE_LIMIT,
  type CommandBatchPlan,
  type CommandGroup,
  type CommandResult,
  type OutputBudgets,
  type PlacedCommand,
  type ProjectCommandGroupReport,
} from '../commands/command-batch.js';
import { commandNotStarted, skippedCommand } from '../commands/command-failure.js';
import { commandProjectPath } from '../commands/command-files.js';
import { BatchOutputs, type AnswerFiles } from '../commands/command-outputs.js';
import { runCommandInProcess } from '../commands/in-process-command.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import type { ProjectObject } from '../project-object/project-object.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { resolveCurrentProject, resolveTargetProject, type AccountProject } from './account-projects.js';
import type { AccountRuntime } from './account-runtime.js';
import type { BatchProgress } from './command-runs.js';
import { openNewProjectObject } from './project-creation.js';

function projectRequired(what: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PROJECT_REQUIRED',
    message: `${what} are kept in a project, and this command has none.`,
    suggestion: 'Open one with ["project", "open", "<name>"] or pass --project.',
  });
}

/**
 * Runs one renku_command batch from the AccountObject, group by group in
 * order. A group runs in the object of the Project it needs, as the account
 * has it when the group starts, since an earlier command may have opened or
 * created another; a group that needs the account alone, or names a Project
 * the account does not have, runs here. A new Project is allocated here and
 * created in its own object, and forgotten when its creation fails. The
 * inline budgets are shared across the groups, and a failed command stops
 * the rest unless the batch continues on failure.
 */
export class AccountCommandBatch {
  readonly #runtime: AccountRuntime;
  readonly #env: Env;
  readonly #plan: CommandBatchPlan;
  readonly #progress: BatchProgress;
  #budgets: OutputBudgets = { answerCharacters: ANSWERS_INLINE_BUDGET, errorCharacters: ERRORS_INLINE_LIMIT };

  constructor(input: { runtime: AccountRuntime; env: Env; plan: CommandBatchPlan; progress: BatchProgress }) {
    this.#runtime = input.runtime;
    this.#env = input.env;
    this.#plan = input.plan;
    this.#progress = input.progress;
  }

  async run(): Promise<CommandResult[]> {
    await this.#placeCurrentUploads();
    const results: CommandResult[] = [];
    let stopped = false;
    for (const group of this.#plan.groups) {
      const groupResults: CommandResult[] = stopped ? group.commands.map(skippedCommand) : await this.#runGroup(group);
      results.push(...groupResults);
      this.#progress.running(null);
      this.#progress.finished(group.commands.length);
      stopped ||= this.#plan.onFailure === 'stop' && groupResults.some((result) => result.outcome === 'failed');
    }
    return results;
  }

  /** Uploads to the current Project arrive before any command runs; one that cannot be placed fails the batch. */
  async #placeCurrentUploads(): Promise<void> {
    const current = await resolveCurrentProject(this.#runtime);
    if (current) await unwrapRpc(this.#projectObject(current).placePendingUploads());
  }

  async #runGroup(group: CommandGroup): Promise<CommandResult[]> {
    if (group.target.kind === 'newProject') return await this.#createProject(group, group.target.projectName);
    const project = await resolveTargetProject(this.#runtime, group.target);
    return project ? await this.#runInProject(this.#projectObject(project), group.commands) : await this.#runHere(group.commands);
  }

  /** `create <name>`: allocated here, created in the new Project's own object. */
  async #createProject(group: CommandGroup, projectName: string): Promise<CommandResult[]> {
    let created;
    try {
      created = await openNewProjectObject(this.#runtime, this.#env, projectName);
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      // Core answers here, as on a person's own computer, for a name the account uses or Core refuses.
      return await this.#runHere(group.commands);
    }
    try {
      const results = await this.#runInProject(created.project, group.commands);
      if (results.some((result) => result.outcome !== 'succeeded')) await created.forget();
      return results;
    } catch (error) {
      await created.forget();
      throw error;
    }
  }

  async #runInProject(project: DurableObjectStub<ProjectObject>, commands: PlacedCommand[]): Promise<CommandResult[]> {
    const { runId } = this.#progress;
    this.#progress.running(async () => await unwrapRpc(project.runningCommandOutput(runId)));
    // The stub's type of this answer is too deep for TypeScript; RPC copies it unchanged.
    const report = await unwrapRpc((project as unknown as Pick<ProjectObject, 'runCommands'>).runCommands({
      runId, commands, onFailure: this.#plan.onFailure, saveAnswers: this.#plan.saveAnswers, aiApp: this.#plan.aiApp, budgets: this.#budgets,
    })) as ProjectCommandGroupReport;
    this.#budgets = report.budgets;
    return report.results;
  }

  /** Commands that need the account alone, run in this object; their files and saved answers are the current Project's. */
  async #runHere(commands: PlacedCommand[]): Promise<CommandResult[]> {
    const current = await resolveCurrentProject(this.#runtime);
    const project = current ? this.#projectObject(current) : null;
    const outputs = new BatchOutputs(this.#budgets, this.#plan.saveAnswers);
    const results: CommandResult[] = [];
    let stopped = false;
    for (const command of commands) {
      const result: CommandResult = stopped ? skippedCommand(command) : await this.#runHereOne(command, project, outputs);
      results.push(result);
      stopped ||= result.outcome === 'failed' && this.#plan.onFailure === 'stop';
    }
    this.#budgets = outputs.budgets;
    return results;
  }

  async #runHereOne(command: PlacedCommand, project: DurableObjectStub<ProjectObject> | null, outputs: BatchOutputs): Promise<CommandResult> {
    try {
      await this.#prepareHere(command, project);
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      return commandNotStarted(command, error);
    }
    const output = await runCommandInProcess({
      args: command.args,
      coreHost: this.#runtime.coreHost,
      aiApp: this.#plan.aiApp,
      commandFiles: currentProjectCommandFiles(project),
    }, (printed) => this.#progress.running(async () => ({ index: command.index, stdout: printed() })));
    return {
      index: command.index,
      args: command.args,
      outcome: output.exitCode === 0 ? 'succeeded' : 'failed',
      exitCode: output.exitCode,
      ...(await outputs.settle({ runId: this.#progress.runId, index: command.index, output, answers: project ? projectAnswerFiles(project) : null })),
    };
  }

  async #prepareHere(command: PlacedCommand, project: DurableObjectStub<ProjectObject> | null): Promise<void> {
    const files = command.files ?? {};
    if (Object.keys(files).length > 0) {
      if (!project) throw projectRequired('Inline files');
      await unwrapRpc(project.writeInlineFiles(files));
    }
    if (this.#plan.saveAnswers && !project) throw projectRequired('Saved answers');
  }

  #projectObject(project: AccountProject): DurableObjectStub<ProjectObject> {
    return projectObjectOf(this.#env, { accountId: this.#runtime.accountId, projectId: project.projectId });
  }
}

/** The documents an account command names by path are the current Project's files. */
function currentProjectCommandFiles(project: DurableObjectStub<ProjectObject> | null): CommandFiles {
  const requireProject = () => {
    if (!project) throw projectRequired('Files a command reads or writes');
    return project;
  };
  return {
    source: (file) => {
      requireProject();
      return { sourceProjectPath: commandProjectPath(file) };
    },
    readBytes: async (file) => await unwrapRpc(requireProject().readCommandFile(file)),
    writeText: async (file, text) => {
      await unwrapRpc(requireProject().writeCommandFile(file, text));
      return file;
    },
  };
}

function projectAnswerFiles(project: DurableObjectStub<ProjectObject>): AnswerFiles {
  return { saveAnswer: async (runId, index, text) => await unwrapRpc(project.saveCommandAnswer(runId, index, text)) };
}
