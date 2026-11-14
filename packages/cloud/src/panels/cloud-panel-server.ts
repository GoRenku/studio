import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createCodexServer, type CodexServerOptions } from '@gorenku/studio-codex';
import { createCodexProviderComposition } from '@gorenku/studio-cli/codex-provider-composition';
import { RENKU_CLOUD_MCP_SERVER } from '../agent-tools/mcp-server-info.js';

/** What each place that builds the cloud's panel server supplies: the panel pages, where panel records live, how panel media reaches panels, how reference thumbnails are made. */
export type CloudPanelServerParts = Pick<CodexServerOptions, 'panelPages' | 'panelState' | 'panelMediaDelivery' | 'referenceThumbnails'>;

/** The Codex panel server as Renku Cloud runs it: the given parts, with the CLI's estimator and the cloud edition's providers. */
export function createCloudPanelServer(parts: CloudPanelServerParts): McpServer {
  return createCodexServer({ version: RENKU_CLOUD_MCP_SERVER.version, ...parts, ...createCodexProviderComposition({ edition: 'cloud' }) });
}
