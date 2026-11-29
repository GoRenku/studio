import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { renkuAiAppOfMcpClient } from '@gorenku/studio-core/server';
import { accountObjectOf } from '../objects/object-stubs.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import type { AgentToolContext } from './agent-tool-context.js';
import { registerCommandTool } from './command-tool.js';
import { registerDownloadTool } from './download-tool.js';
import { registerGuideTool } from './guide-tool.js';
import { RENKU_CLOUD_MCP_SERVER, renkuCloudMcpInstructions } from './mcp-server-info.js';
import type { PluginSession } from './plugin-release.js';
import { registerUploadTool } from './upload-tool.js';
import { registerViewTool } from './view-tool.js';

/**
 * One MCP request's server: the five tools that give an AI app Renku in the
 * cloud. The tool handlers stay thin; they say which object owns the work
 * and call it. It also declares resources, which the front door answers with
 * the Codex panels' (see routes/agent-mcp.ts). Its instructions start with
 * the session's plugin notice, when there is one.
 */
export function createAgentToolServer(env: Env, accountId: string, session: PluginSession): McpServer {
  const server = new McpServer(RENKU_CLOUD_MCP_SERVER, { instructions: renkuCloudMcpInstructions(session.notice, session.aiApp) });
  server.server.registerCapabilities({ resources: {} });
  const context: AgentToolContext = {
    env,
    accountId,
    account: accountObjectOf(env, accountId),
    aiApp: () => renkuAiAppOfMcpClient(server.server.getClientVersion()?.name),
    pluginUpdateNotice: session.notice,
  };
  registerGuideTool(server, BUNDLED_PRODUCT_FILES);
  registerCommandTool(server, context);
  registerUploadTool(server, context);
  registerDownloadTool(server, context);
  registerViewTool(server, context);
  return server;
}
