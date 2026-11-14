import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { renkuAiAppOfMcpClient } from '@gorenku/studio-core/server';
import { accountObjectOf } from '../objects/object-stubs.js';
import { BUNDLED_PRODUCT_FILES } from '../product-files/bundled-product-files.js';
import type { AgentToolContext } from './agent-tool-context.js';
import { registerCommandTool } from './command-tool.js';
import { registerDownloadTool } from './download-tool.js';
import { registerGuideTool } from './guide-tool.js';
import { registerUploadTool } from './upload-tool.js';
import { registerViewTool } from './view-tool.js';

/** The name and version Renku Cloud's MCP server gives itself. */
const SERVER_INFO = { name: 'renku-cloud', version: '1.0.0' };

/**
 * One MCP request's server: the five tools that give an AI app Renku in the
 * cloud. The tool handlers stay thin; they say which object owns the work
 * and call it.
 */
export function createAgentToolServer(env: Env, accountId: string): McpServer {
  const server = new McpServer(SERVER_INFO);
  const context: AgentToolContext = {
    env,
    accountId,
    account: accountObjectOf(env, accountId),
    aiApp: () => renkuAiAppOfMcpClient(server.server.getClientVersion()?.name),
  };
  registerGuideTool(server, BUNDLED_PRODUCT_FILES);
  registerCommandTool(server, context);
  registerUploadTool(server, context);
  registerDownloadTool(server, context);
  registerViewTool(server, context);
  return server;
}
