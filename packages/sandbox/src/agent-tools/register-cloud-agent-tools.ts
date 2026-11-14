import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { LinksClient } from '../links/links-client.js';
import type { CloudStorageClient } from '@gorenku/studio-core/server/cloud-saves';
import { registerCommandTool } from './command-tool.js';
import type { CommandRuns } from './command-runs.js';
import { registerDownloadTool } from './download-tool.js';
import { registerGuideTool } from './guide-tool.js';
import { registerUploadTool } from './upload-tool.js';
import { registerViewTool } from './view-tool.js';

export interface CloudAgentToolDependencies {
  runs: CommandRuns;
  links: LinksClient;
  storage: CloudStorageClient;
}

/** The five tools that give an AI app Renku in the cloud, next to the existing panel tools. */
export function registerCloudAgentTools(server: McpServer, deps: CloudAgentToolDependencies): void {
  registerGuideTool(server);
  registerCommandTool(server, deps);
  registerUploadTool(server, deps.links);
  registerDownloadTool(server, deps);
  registerViewTool(server);
}
