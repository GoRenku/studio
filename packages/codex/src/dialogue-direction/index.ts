import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { DIALOGUE_DIRECTION_URI, registerDialogueDirectionOpening } from './opening.js';
import { registerDirectionPanelResource, registerDirectionSessionResources } from './resources.js';
import { DialogueDirectionState } from './session-state.js';
import { registerDirectionTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface DialogueDirectionOptions {
  pages: PanelPages;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  providerCatalog: ProviderCatalog;
  homeDir?: string;
}

export function registerDialogueDirection(server: McpServer, options: DialogueDirectionOptions): void {
  const state = new DialogueDirectionState(options.panelState);
  registerDirectionPanelResource(server, DIALOGUE_DIRECTION_URI, 'Dialogue direction', options.pages, options.mediaDelivery.resourceDomains);
  registerDialogueDirectionOpening(server, state, options.providerCatalog, options.homeDir);
  registerDirectionTools(server, state, options.providerCatalog, options.homeDir);
  registerDirectionSessionResources(server, state, options.mediaDelivery, options.homeDir);
}
