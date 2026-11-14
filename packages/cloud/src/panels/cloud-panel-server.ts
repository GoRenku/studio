import { createCodexServerForEdition, type CodexServerEditionParts } from '@gorenku/studio-cli/codex-server-composition';
import { RENKU_CLOUD_MCP_SERVER } from '../agent-tools/mcp-server-info.js';
import { BUNDLED_PANEL_PAGES } from './bundled-panel-pages.js';

/** What each place that builds the cloud's panel server supplies: where panel records live, how panel media reaches panels, how reference thumbnails are made. */
export type CloudPanelServerParts = Pick<CodexServerEditionParts, 'panelState' | 'panelMediaDelivery' | 'referenceThumbnails'>;

/** The Codex panel server as Renku Cloud runs it: the bundled panel pages and the cloud edition's providers, with the given parts. */
export function createCloudPanelServer(parts: CloudPanelServerParts): ReturnType<typeof createCodexServerForEdition> {
  return createCodexServerForEdition({ version: RENKU_CLOUD_MCP_SERVER.version, panelPages: BUNDLED_PANEL_PAGES, ...parts }, { edition: 'cloud' });
}
