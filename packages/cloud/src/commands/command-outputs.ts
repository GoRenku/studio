import { StructuredError } from '@gorenku/studio-diagnostics';
import { ANSWERS_FOLDER, type CommandAnswer, type CommandResult, type OutputBudgets } from './command-batch.js';
import type { InProcessOutput } from './in-process-command.js';

/** The Project path of the answer to command `index` of batch run `runId`. */
export function answerPath(runId: string, index: number): string {
  return `${ANSWERS_FOLDER}/${runId}/${index}.txt`;
}

/** Where a command's answer can be kept as a file: a Project's answers folder, with a download link. */
export interface AnswerFiles {
  saveAnswer(runId: string, index: number, text: string): Promise<CommandAnswer>;
}

function outputTooLarge(message: string, suggestion: string): StructuredError {
  return new StructuredError({ code: 'CLOUD_COMMAND_OUTPUT_TOO_LARGE', message, suggestion });
}

/**
 * The inline budgets one batch's commands share, wherever each runs. An
 * answer comes back inline while it fits what is left of the answer budget;
 * past it, or always when the batch saves answers, it is saved as a file in
 * a Project and comes back as a link. Error output must fit what is left of
 * the error budget.
 */
export class BatchOutputs {
  #budgets: OutputBudgets;
  readonly #saveAnswers: boolean;

  constructor(budgets: OutputBudgets, saveAnswers: boolean) {
    this.#budgets = { ...budgets };
    this.#saveAnswers = saveAnswers;
  }

  get budgets(): OutputBudgets {
    return { ...this.#budgets };
  }

  /** The answer a command returns, and its error output; `answers` is where its Project keeps saved answers, or null without one. */
  async settle(input: { runId: string; index: number; output: InProcessOutput; answers: AnswerFiles | null }): Promise<Pick<CommandResult, 'stdout' | 'stderr' | 'answer'>> {
    const { index, output } = input;
    if (output.stderr.length > this.#budgets.errorCharacters) {
      throw outputTooLarge(
        `commands[${index}] wrote ${output.stderr.length} characters of errors, over the ${this.#budgets.errorCharacters} characters left for the batch's error output.`,
        'Send fewer commands in one batch, or run a narrower command.',
      );
    }
    this.#budgets.errorCharacters -= output.stderr.length;
    if (!this.#saveAnswers && output.stdout.length <= this.#budgets.answerCharacters) {
      this.#budgets.answerCharacters -= output.stdout.length;
      return { stdout: output.stdout, stderr: output.stderr };
    }
    if (!input.answers) {
      throw outputTooLarge(
        `commands[${index}] finished, but its answer of ${output.stdout.length} characters is over the ${this.#budgets.answerCharacters} characters left of the batch's inline budget, and it has no project to save the answer in.`,
        'Open a project with ["project", "open", "<name>"] or pass --project, so a big answer comes back as a file; or run a narrower command.',
      );
    }
    return { answer: await input.answers.saveAnswer(input.runId, index, output.stdout), stderr: output.stderr };
  }
}
