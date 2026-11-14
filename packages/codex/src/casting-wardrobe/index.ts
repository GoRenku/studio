import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { castingWardrobeResourceResult } from './diagnostics.js';
import { CASTING_WARDROBE_URI, registerCastingWardrobeOpening } from './opening.js';
import { registerCastingWardrobeResources } from './resources.js';
import { CastingWardrobeState } from './session-state.js';
import { registerCastingWardrobeTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface CastingWardrobeOptions {
  pages: PanelPages;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  homeDir?: string;
}

export function registerCastingWardrobe(server: McpServer, options: CastingWardrobeOptions): void {
  const state = new CastingWardrobeState(options.panelState);
  registerPanelAppResource(server, { uri: CASTING_WARDROBE_URI, title: 'Looks and wardrobe', page: 'casting-wardrobe', pages: options.pages, displayMode: 'inline', resourceDomains: options.mediaDelivery.resourceDomains }, castingWardrobeResourceResult);
  registerCastingWardrobeOpening(server, state, options.homeDir);
  registerCastingWardrobeTools(server, state);
  registerCastingWardrobeResources(server, state, options.mediaDelivery, options.homeDir);
}
