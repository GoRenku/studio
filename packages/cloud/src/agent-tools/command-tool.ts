import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { BatchCommand, CommandBatchPlan, CommandBatchReport } from '../commands/command-batch.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import type { AgentToolContext } from './agent-tool-context.js';
import { planCommandBatch } from './command-batch-plan.js';
import { pluginUpdateNoticeText } from './mcp-server-info.js';
import { guardedTool, toolError, toolResult } from './tool-results.js';

const COMMAND_TOOL_DESCRIPTION = [
  'Run renku commands in Renku Cloud: the same commands the skills use, in the current project (or the one a command names with --project).',
  'Pass commands, a list of 1 to 50 commands that run in order, each { args, files? }. args is the argument list after `renku`, one item per argument. There is no shell, so pipes, redirects, variables and ; are passed as plain text.',
  'files writes the text documents a command reads, keyed by paths under tmp/, such as tmp/operations/cast-operations.json; 5 MB in total per call.',
  'Each command\'s answer comes back in order, with its exit code. A command fails when it exits non-zero; the rest are then skipped, unless you pass onFailure: "continue".',
  'Answers share 100,000 characters. An answer past that, or every answer when you pass saveAnswers: true, is saved under tmp/answers/ and comes back as a one-hour download link: fetch it with curl and read or filter it on your computer, for example with jq.',
  'One command cannot use another\'s answer: when later commands need ids from an answer, send them in a second call.',
  'A call waits up to 45 seconds; a longer batch returns a runId, which you pass back as { runId } to keep waiting. While it runs, runningCommand shows what the command now running has printed so far, such as the recorder link shot-plan staging record hands out.',
  'Not available in the cloud: machine setup (init, studio start, credentials, update, codex permissions), telemetry enable|disable, --storage-root, --file -, and generation execute or recover.',
].join(' ');

const commandInput = {
  commands: z.array(z.object({
    args: z.array(z.string().max(20_000)).min(1).max(300).describe('Arguments for the renku program, one per item, exactly as you would type them after `renku`, such as ["cast", "list", "--json"].'),
    files: z.record(z.string(), z.string()).optional().describe('Text files to write before this command runs, keyed by project-relative paths under tmp/.'),
  })).min(1).max(50).optional().describe('The commands to run, in order.'),
  onFailure: z.enum(['stop', 'continue']).optional().describe('After a failed command: "stop" skips the rest (the default); "continue" runs them anyway.'),
  saveAnswers: z.boolean().optional().describe('Save every answer as a file and return download links, even when it would fit inline.'),
  runId: z.string().max(64).optional().describe('Keep waiting for a batch that is still running. Pass it alone.'),
};

interface CommandInput {
  commands?: BatchCommand[];
  onFailure?: CommandBatchPlan['onFailure'];
  saveAnswers?: boolean;
  runId?: string;
}

export function registerCommandTool(server: McpServer, context: AgentToolContext): void {
  server.registerTool('renku_command', {
    title: 'Run renku commands',
    description: COMMAND_TOOL_DESCRIPTION,
    inputSchema: commandInput,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult(withPluginUpdate(await runCommandInput(context, input), context))));
}

/**
 * While the person's plugin is older than the required release, every
 * command result carries the notice too, so the agent meets it mid-work.
 * The commands still ran.
 */
function withPluginUpdate(report: CommandBatchReport, context: AgentToolContext): Record<string, unknown> {
  const notice = context.pluginUpdateNotice;
  if (notice?.kind !== 'required') return { ...report };
  return { ...report, pluginUpdate: { ...notice, notice: pluginUpdateNoticeText(notice, context.aiApp()) } };
}

/**
 * Checks and groups the batch here, then the account's object runs it,
 * sending each group to the object of the Project it needs.
 */
async function runCommandInput(context: AgentToolContext, input: CommandInput): Promise<CommandBatchReport> {
  if (input.runId !== undefined) {
    if (input.commands !== undefined || input.onFailure !== undefined || input.saveAnswers !== undefined) {
      throw toolError('CLOUD_COMMAND_INPUT_INVALID', 'Pass either commands (with onFailure and saveAnswers) or runId, not both.');
    }
    return await unwrapRpc(context.account.waitForCommandBatch(input.runId)) as CommandBatchReport;
  }
  if (!input.commands) {
    throw toolError('CLOUD_COMMAND_INPUT_INVALID', 'Pass commands, a list of renku commands such as [{ "args": ["cast", "list", "--json"] }], or a runId.');
  }
  const plan = planCommandBatch({ commands: input.commands, onFailure: input.onFailure ?? 'stop', saveAnswers: input.saveAnswers ?? false, aiApp: context.aiApp() });
  return await unwrapRpc(context.account.runCommandBatch(plan)) as CommandBatchReport;
}
