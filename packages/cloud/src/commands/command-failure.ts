import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { CommandResult, PlacedCommand } from './command-batch.js';

/** A failure as the agent reads it: a stable code, the message and, when there are any, the suggestion and issues. */
export function agentFailure(error: unknown): Record<string, unknown> {
  return isStructuredError(error)
    ? { code: error.code, message: error.message, ...(error.suggestion ? { suggestion: error.suggestion } : {}), ...(error.issues.length > 0 ? { issues: error.issues } : {}) }
    : { code: 'CLOUD_TOOL_FAILED', message: error instanceof Error ? error.message : String(error) };
}

/** A command that never started, so it has no exit code: the reason is its error output. */
export function commandNotStarted(command: PlacedCommand, error: unknown): CommandResult {
  return { index: command.index, args: command.args, outcome: 'failed', stderr: JSON.stringify({ error: agentFailure(error) }) };
}

export function skippedCommand(command: PlacedCommand): CommandResult {
  return { index: command.index, args: command.args, outcome: 'skipped' };
}
