import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import type { RenkuAiApp } from '@gorenku/studio-core/server';
import { readRenkuCommandTarget, type RenkuCommandTarget } from '@gorenku/studio-cli/runtime-composition';
import type { BatchCommand, CommandBatchPlan, CommandGroup } from '../commands/command-batch.js';
import { checkBatchFiles } from '../commands/command-files.js';
import { refusedCommandUseFor } from './refused-commands.js';

function refuseUnavailableCommands(commands: readonly BatchCommand[]): void {
  const refused = commands.flatMap((command, index) => {
    const use = refusedCommandUseFor(command.args);
    return use ? [{ index, use }] : [];
  });
  if (refused.length === 0) return;
  const named = refused.map(({ index, use }) => `commands[${index}] (${use.name})`).join(', ');
  throw new StructuredError({
    code: 'CLOUD_COMMAND_NOT_AVAILABLE',
    message: `${named} ${refused.length === 1 ? 'is' : 'are'} not available in Renku Cloud, so no command in this batch ran.`,
    issues: refused.map(({ index, use }) => createDiagnosticError('CLOUD_COMMAND_NOT_AVAILABLE', `${use.name} is not available in Renku Cloud.`, { path: ['commands', String(index), 'args'] }, use.reason)),
    suggestion: refused[0]!.use.reason,
  });
}

function sameTarget(left: RenkuCommandTarget, right: RenkuCommandTarget): boolean {
  // Each new Project is created in a group of its own.
  if (left.kind === 'newProject' || right.kind === 'newProject') return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Consecutive commands that need the same place to run, as the CLI's own parser reads each one. */
export function groupCommandsByTarget(commands: readonly BatchCommand[]): CommandGroup[] {
  const groups: CommandGroup[] = [];
  for (const [index, command] of commands.entries()) {
    const target = readRenkuCommandTarget(command.args);
    const last = groups.at(-1);
    if (last && sameTarget(last.target, target)) last.commands.push({ ...command, index });
    else groups.push({ target, commands: [{ ...command, index }] });
  }
  return groups;
}

/**
 * A renku_command batch, checked before any command runs: no refused
 * command or flag, inline files under tmp/ within 5 MB, and its commands
 * grouped by where each runs.
 */
export function planCommandBatch(input: { commands: BatchCommand[]; onFailure: CommandBatchPlan['onFailure']; saveAnswers: boolean; aiApp: RenkuAiApp }): CommandBatchPlan {
  refuseUnavailableCommands(input.commands);
  checkBatchFiles(input.commands.map((command) => command.files ?? {}));
  return { groups: groupCommandsByTarget(input.commands), total: input.commands.length, onFailure: input.onFailure, saveAnswers: input.saveAnswers, aiApp: input.aiApp };
}
