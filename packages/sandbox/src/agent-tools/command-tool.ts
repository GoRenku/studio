import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveRenkuStorageRoot } from '@gorenku/studio-core/server';
import { readRenkuInvocation } from '@gorenku/studio-cli/runtime-composition';
import { z } from 'zod';
import type { LinksClient } from '../links/links-client.js';
import { writeCommandFiles } from './command-files.js';
import type { CommandRunReport, CommandRuns } from './command-runs.js';
import { resolveToolProject } from './project-context.js';
import { refusedFamilyFor } from './refused-commands.js';
import { guardedTool, sandboxError, toolResult } from './tool-results.js';
import { pullPendingUploads } from './upload-tool.js';

const commandInput = {
  args: z.array(z.string().max(20_000)).max(300).optional().describe('Arguments for the renku program, one per item, exactly as you would type them after `renku`. No shell: quotes, pipes and ; are passed as text.'),
  files: z.record(z.string(), z.string()).optional().describe('Text files to write before running, keyed by project-relative paths under tmp/, such as tmp/operations/cast-operations.json. 5 MB in total.'),
  runId: z.string().max(64).optional().describe('Continue waiting for a command that is still running.'),
};

type CommandInput = { args?: string[]; files?: Record<string, string>; runId?: string };

export function registerCommandTool(server: McpServer, deps: { runs: CommandRuns; links: LinksClient }): void {
  server.registerTool('renku_command', {
    title: 'Run a renku command',
    description: 'Run one `renku` command in Renku Cloud, the same commands the skills use, in the current project\'s folder (or the one named with --project). Pass args as a list; there is no shell. Write the JSON documents a command reads with files (under tmp/ only). Waits up to 45 seconds; a longer command returns a runId to pass back. Machine setup commands and `generation execute`/`recover` are not available in the cloud.',
    inputSchema: commandInput,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => toolResult(await runCommand(deps, input))));
}

async function runCommand(deps: { runs: CommandRuns; links: LinksClient }, input: CommandInput): Promise<CommandRunReport> {
  if (input.runId !== undefined) {
    if (input.args !== undefined || input.files !== undefined) {
      throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', 'Pass either args (with optional files) or runId, not both.');
    }
    return await deps.runs.wait(input.runId);
  }
  if (!input.args || input.args.length === 0) {
    throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', 'Pass args, the renku command as a list, such as ["cast", "list", "--json"].');
  }
  const refused = refusedFamilyFor(input.args);
  if (refused) {
    throw sandboxError('SANDBOX_COMMAND_NOT_AVAILABLE', `renku ${refused.words.join(' ')} is not available in Renku Cloud.`, refused.reason);
  }
  const project = await resolveToolProject(readRenkuInvocation(input.args).projectName);
  if (input.files && Object.keys(input.files).length > 0) {
    if (!project) {
      throw sandboxError('SANDBOX_COMMAND_INPUT_INVALID', 'Inline files need a project.', 'Open one with ["project", "open", "<name>"] or pass --project.');
    }
    await writeCommandFiles(project, input.files);
  }
  await pullPendingUploads(deps.links);
  const runId = deps.runs.start(input.args, project?.projectFolder ?? (await resolveRenkuStorageRoot()));
  return await deps.runs.wait(runId);
}
