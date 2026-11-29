import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { castingBoardResourceResult } from './diagnostics.js';
import { CASTING_BOARD_URI, registerCastingBoardOpening } from './opening.js';
import { registerCastingBoardResources } from './resources.js';
import { CastingBoardState } from './session-state.js';
import { registerCastingBoardTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface CastingBoardOptions {
  pages: PanelPages;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  homeDir?: string;
}

export function registerCastingBoard(server: McpServer, options: CastingBoardOptions): void {
  const state = new CastingBoardState(options.panelState);
  registerPanelAppResource(server, { uri: CASTING_BOARD_URI, title: 'Casting board', page: 'casting-board', pages: options.pages, displayMode: 'fullscreen', resourceDomains: options.mediaDelivery.resourceDomains }, castingBoardResourceResult);
  registerCastingBoardOpening(server, state, options.homeDir);
  registerCastingBoardTools(server, state, options.homeDir);
  registerCastingBoardResources(server, state, options.mediaDelivery, options.homeDir);
}
