import { createResourceBlobMediaDelivery, startCodexServer } from '@gorenku/studio-codex';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { StudioCommandOptions } from './contracts.js';
import { createCodexServerOptions } from '../../runtime-composition/codex-server-options.js';

export async function runStudioMcpCommand(options: StudioCommandOptions): Promise<number> {
  if (options.input.length !== 1 || options.json) {
    throw new StructuredError({ code: 'CODEX_REVIEW_INVALID', message: 'Usage: renku studio mcp. Stdout is reserved for the MCP protocol.' });
  }
  await startCodexServer(createCodexServerOptions({ homeDir: options.homeDir, panelMediaDelivery: createResourceBlobMediaDelivery() }));
  return 0;
}
